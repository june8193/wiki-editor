import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import type { AppUpdateStatus } from '@shared/update'
import { AutoUpdateService, type AppUpdaterLike } from './AutoUpdateService'

class FakeAppUpdater extends EventEmitter implements AppUpdaterLike {
  autoDownload = false
  autoInstallOnAppQuit = false
  checkForUpdates = vi.fn<() => Promise<unknown>>(async () => undefined)
  quitAndInstall = vi.fn()
}

describe('AutoUpdateService', () => {
  it('configures autoDownload and autoInstallOnAppQuit and starts auto-check once only when packaged and enabled', async () => {
    const updater = new FakeAppUpdater()
    const service = new AutoUpdateService({
      updater,
      isPackaged: true,
      currentVersion: '1.14.0'
    })

    expect(updater.autoDownload).toBe(true)
    expect(updater.autoInstallOnAppQuit).toBe(true)
    expect(service.getStatus()).toEqual({ state: 'idle' })

    await service.startAutoCheck(false)
    expect(updater.checkForUpdates).not.toHaveBeenCalled()

    const firstCheck = service.startAutoCheck(true)
    expect(service.getStatus()).toEqual({ state: 'checking', source: 'auto' })
    await firstCheck
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(1)

    // Subsequent startAutoCheck call does not re-trigger
    updater.emit('update-not-available', { version: '1.14.0' })
    await service.startAutoCheck(true)
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(1)
  })

  it('returns unsupported(not-packaged) on manual check without calling updater when unpackaged', async () => {
    const updater = new FakeAppUpdater()
    const service = new AutoUpdateService({
      updater,
      isPackaged: false,
      currentVersion: '1.14.0'
    })

    await service.startAutoCheck(true)
    expect(updater.checkForUpdates).not.toHaveBeenCalled()
    expect(service.getStatus()).toEqual({ state: 'idle' })

    const status = await service.checkForUpdates('manual')
    expect(updater.checkForUpdates).not.toHaveBeenCalled()
    expect(status).toEqual({ state: 'unsupported', reason: 'not-packaged', source: 'manual' })
  })

  it('tracks available -> downloading -> downloaded transitions and guards duplicate checks', async () => {
    const updater = new FakeAppUpdater()
    let resolveCheck!: () => void
    updater.checkForUpdates.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveCheck = resolve
        })
    )

    const service = new AutoUpdateService({
      updater,
      isPackaged: true,
      currentVersion: '1.14.0'
    })
    const events: AppUpdateStatus[] = []
    service.onStatusChanged((status) => events.push(status))

    const pending = service.checkForUpdates('manual')
    // Duplicate check while checking must be ignored
    const duplicateWhileChecking = await service.checkForUpdates('auto')
    expect(duplicateWhileChecking).toEqual({ state: 'checking', source: 'manual' })
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(1)

    updater.emit('update-available', { version: '1.15.0' })
    updater.emit('download-progress', { percent: 42.6 })
    // Duplicate check while downloading must be ignored
    const duplicateWhileDownloading = await service.checkForUpdates('manual')
    expect(duplicateWhileDownloading).toEqual({
      state: 'downloading',
      version: '1.15.0',
      percent: 43,
      source: 'manual'
    })
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(1)

    updater.emit('update-downloaded', { version: '1.15.0' })
    resolveCheck()
    await pending

    expect(service.getStatus()).toEqual({
      state: 'downloaded',
      version: '1.15.0',
      source: 'manual'
    })

    // Duplicate check when already downloaded re-emits downloaded without network call
    const eventsBefore = events.length
    const recheck = await service.checkForUpdates('manual')
    expect(recheck).toEqual({ state: 'downloaded', version: '1.15.0', source: 'manual' })
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(1)
    expect(events.length).toBe(eventsBefore + 1)
  })

  it('transitions to error on updater failure and logs warning for auto checks', async () => {
    const updater = new FakeAppUpdater()
    updater.checkForUpdates.mockRejectedValueOnce(new Error('network timeout'))
    const logWarn = vi.fn()
    const service = new AutoUpdateService({
      updater,
      isPackaged: true,
      currentVersion: '1.14.0',
      logService: { warn: logWarn, error: vi.fn() } as never
    })

    const status = await service.checkForUpdates('auto')
    expect(status).toEqual({
      state: 'error',
      message: 'network timeout',
      source: 'auto'
    })
    expect(logWarn).toHaveBeenCalledTimes(1)
  })

  it('aborts quitAndInstall when prepareQuitAndInstall returns false and proceeds when true', async () => {
    const updater = new FakeAppUpdater()
    const prepareQuitAndInstall = vi.fn<() => Promise<boolean>>()
    const service = new AutoUpdateService({
      updater,
      isPackaged: true,
      currentVersion: '1.14.0',
      prepareQuitAndInstall
    })

    // Not downloaded yet
    expect(await service.quitAndInstall()).toBe(false)
    expect(prepareQuitAndInstall).not.toHaveBeenCalled()

    await service.checkForUpdates('auto')
    updater.emit('update-downloaded', { version: '1.15.0' })

    prepareQuitAndInstall.mockResolvedValueOnce(false)
    expect(await service.quitAndInstall()).toBe(false)
    expect(updater.quitAndInstall).not.toHaveBeenCalled()

    prepareQuitAndInstall.mockResolvedValueOnce(true)
    expect(await service.quitAndInstall()).toBe(true)
    expect(updater.quitAndInstall).toHaveBeenCalledTimes(1)
    expect(updater.quitAndInstall).toHaveBeenCalledWith(true, true)
  })
})
