import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import { UPDATE_IPC_CHANNELS } from '@shared/ipc'
import { AutoUpdateService, type AppUpdaterLike } from '../update/AutoUpdateService'
import { createFakeIpcMain } from './ipcTestHelpers'
import { registerUpdateIpc } from './registerUpdateIpc'

function createFakeWebContents(id: number) {
  const sent: Array<{ channel: string; args: unknown[] }> = []
  return {
    id,
    sent,
    isDestroyed: () => false,
    send: (channel: string, ...args: unknown[]) => {
      sent.push({ channel, args })
    }
  }
}

class FakeAppUpdater extends EventEmitter implements AppUpdaterLike {
  autoDownload = false
  autoInstallOnAppQuit = false
  checkForUpdates = vi.fn<() => Promise<unknown>>(async () => undefined)
  quitAndInstall = vi.fn()
}

describe('registerUpdateIpc', () => {
  it('handles checkForUpdates, getStatus, quitAndInstall, and broadcasts status changes to targets', async () => {
    const ipcMain = createFakeIpcMain()
    const updater = new FakeAppUpdater()
    const updateService = new AutoUpdateService({
      updater,
      isPackaged: true,
      currentVersion: '1.14.0'
    })
    const mainTarget1 = createFakeWebContents(1)
    const mainTarget2 = createFakeWebContents(2)

    const dispose = registerUpdateIpc({
      ipcMain,
      updateService,
      getTargets: () => [mainTarget1, mainTarget2]
    })

    expect(ipcMain.hasHandler(UPDATE_IPC_CHANNELS.checkForUpdates)).toBe(true)
    expect(ipcMain.hasHandler(UPDATE_IPC_CHANNELS.getStatus)).toBe(true)
    expect(ipcMain.hasHandler(UPDATE_IPC_CHANNELS.quitAndInstall)).toBe(true)

    expect(await ipcMain.invoke(UPDATE_IPC_CHANNELS.getStatus)).toEqual({ state: 'idle' })

    const checkPromise = ipcMain.invoke(UPDATE_IPC_CHANNELS.checkForUpdates)
    updater.emit('update-available', { version: '1.15.0' })
    updater.emit('update-downloaded', { version: '1.15.0' })
    const result = await checkPromise

    expect(result).toEqual({ state: 'downloaded', version: '1.15.0', source: 'manual' })
    expect(mainTarget1.sent).toContainEqual({
      channel: UPDATE_IPC_CHANNELS.statusChanged,
      args: [{ state: 'downloaded', version: '1.15.0', source: 'manual' }]
    })
    expect(mainTarget2.sent).toContainEqual({
      channel: UPDATE_IPC_CHANNELS.statusChanged,
      args: [{ state: 'downloaded', version: '1.15.0', source: 'manual' }]
    })

    const installed = await ipcMain.invoke(UPDATE_IPC_CHANNELS.quitAndInstall)
    expect(installed).toBe(true)
    expect(updater.quitAndInstall).toHaveBeenCalledTimes(1)

    dispose()
    expect(ipcMain.hasHandler(UPDATE_IPC_CHANNELS.checkForUpdates)).toBe(false)
    expect(ipcMain.hasHandler(UPDATE_IPC_CHANNELS.getStatus)).toBe(false)
    expect(ipcMain.hasHandler(UPDATE_IPC_CHANNELS.quitAndInstall)).toBe(false)
  })
})
