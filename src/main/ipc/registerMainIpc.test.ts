import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CONFIG_IPC_CHANNELS, UPDATE_IPC_CHANNELS } from '@shared/ipc'
import { WIKI_IPC_CONTRACT, type IpcEndpoint } from '@shared/ipcContract'
import { ConfigService } from '../config/ConfigService'
import { GitService } from '../git/GitService'
import { LogService } from '../logging/LogService'
import { AutoUpdateService } from '../update/AutoUpdateService'
import { WorkspaceStateService } from '../workspace/WorkspaceStateService'
import type { IpcMainLike, WebContentsLike } from './ipcHelpers'
import { createFakeIpcMain } from './ipcTestHelpers'
import { type MainIpcWindowHost, type RegisterMainIpcOptions, registerMainIpc } from './registerMainIpc'

function collectAllInvokeChannels(): string[] {
  const channels: string[] = []
  for (const namespace of Object.values(WIKI_IPC_CONTRACT)) {
    for (const endpoint of Object.values(namespace as Record<string, IpcEndpoint>)) {
      if (endpoint.kind === 'invoke') {
        channels.push(endpoint.channel)
      }
    }
  }
  return channels.sort()
}

function createTrackingIpcMain(options: { failOnCall?: number } = {}) {
  const base = createFakeIpcMain()
  const registered = new Set<string>()
  let handleCallCount = 0

  const ipcMain: IpcMainLike = {
    handle(channel, listener) {
      handleCallCount += 1
      if (options.failOnCall !== undefined && handleCallCount === options.failOnCall) {
        throw new Error(`Simulated registration failure on ${channel}`)
      }
      registered.add(channel)
      base.handle(channel, listener)
    },
    removeHandler(channel) {
      registered.delete(channel)
      base.removeHandler(channel)
    }
  }

  return {
    ipcMain,
    invoke: base.invoke,
    invokeFrom: base.invokeFrom,
    getRegisteredChannels: () => Array.from(registered).sort()
  }
}

function createFakeWindowHost(target?: WebContentsLike): MainIpcWindowHost {
  const targets = target ? [target] : []
  return {
    resolveSession: () => undefined,
    forEachSession: () => {},
    onSessionCreated: () => () => {},
    onSessionDisposed: () => () => {},
    openWorkspaceInSession: vi.fn(async () => ({
      rootPath: '/tmp/ws',
      name: 'ws',
      entries: []
    })),
    openWorkspaceInNewWindow: vi.fn(async () => ({
      status: 'opened' as const,
      windowId: 2,
      rootPath: '/tmp/ws'
    })),
    focusWorkspaceIfOpen: vi.fn(async () => ({ focused: false as const })),
    onTabDragStateChanged: () => () => {},
    getWebContentsTargets: () => targets,
    getMainWebContentsTargets: () => targets,
    getWorkspaceServiceForSender: () => undefined,
    isMainWebContents: () => true,
    getWindowInitContext: () => ({ role: 'main', initialTabs: [] }),
    detachTabToNewWindow: () => ({ windowId: 2 }),
    startTabDrag: (sender, input) => {
      void sender
      return {
        dragSessionId: 'drag-1',
        sourceWindowId: 1,
        paneId: input.paneId,
        tabId: input.tabId,
        payload: input.payload,
        outcome: 'pending'
      }
    },
    updateTabDragOutcome: () => null,
    acceptTabDragDrop: () => ({ accepted: false, reason: 'no-active-drag' }),
    endTabDrag: () => ({ detached: false, outcome: 'cancelled' }),
    closeCurrentWindow: vi.fn(),
    resolveCloseRequest: vi.fn(),
    setCloseFlushEnabled: vi.fn()
  }
}

async function createTempServices(dir: string) {
  const logService = new LogService(join(dir, 'logs'))
  const configService = new ConfigService(join(dir, 'config.json'), { logService })
  const workspaceStateService = new WorkspaceStateService(join(dir, 'workspace-state.json'), {
    logService
  })
  const gitService = new GitService({ logService })
  const updater = {
    autoDownload: true,
    autoInstallOnAppQuit: true,
    on: vi.fn(() => updater),
    removeListener: vi.fn(() => updater),
    checkForUpdates: vi.fn(async () => null),
    quitAndInstall: vi.fn()
  }
  const updateService = new AutoUpdateService({
    updater,
    isPackaged: false,
    currentVersion: '1.0.0',
    logService
  })
  return { logService, configService, workspaceStateService, gitService, updateService }
}

function createBaseRegisterOptions(
  ipcMain: IpcMainLike,
  services: Awaited<ReturnType<typeof createTempServices>>,
  target?: WebContentsLike
): RegisterMainIpcOptions {
  return {
    ipcMain,
    ...services,
    windowManager: createFakeWindowHost(target),
    clipboard: {
      writeText: vi.fn(),
      writeImage: vi.fn()
    },
    shell: {
      openExternal: vi.fn(async () => {})
    },
    diagram: {
      createImageFromBuffer: vi.fn(() => ({ isEmpty: () => false })),
      showSaveDialog: vi.fn(async () => ({ canceled: true })),
      writeFile: vi.fn(async () => {})
    },
    workspace: {
      selectDirectory: vi.fn(async () => null)
    },
    menu: {
      onQuit: vi.fn(),
      onCopyBugReport: vi.fn(),
      onOpenLogFolder: vi.fn(),
      onShowVersion: vi.fn(),
      onCheckForUpdates: vi.fn()
    }
  }
}

describe('registerMainIpc registry module', () => {
  const tempDirs: string[] = []

  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('registers every invoke endpoint in WIKI_IPC_CONTRACT and disposes all handlers idempotently', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'wiki-main-ipc-'))
    tempDirs.push(dir)
    const services = await createTempServices(dir)
    const sentEvents: Array<{ channel: string; payload: unknown }> = []
    const mainTarget: WebContentsLike = {
      isDestroyed: () => false,
      send: (channel, payload) => {
        sentEvents.push({ channel, payload })
      }
    }
    const ipc = createTrackingIpcMain()

    const dispose = registerMainIpc(createBaseRegisterOptions(ipc.ipcMain, services, mainTarget))

    expect(ipc.getRegisteredChannels()).toEqual(collectAllInvokeChannels())

    // Smoke-check event broadcast wiring through config and update services
    await ipc.invoke(CONFIG_IPC_CHANNELS.update, { theme: 'dark' })
    expect(sentEvents.some((e) => e.channel === CONFIG_IPC_CHANNELS.changed)).toBe(true)

    await ipc.invoke(UPDATE_IPC_CHANNELS.checkForUpdates)
    expect(sentEvents.some((e) => e.channel === UPDATE_IPC_CHANNELS.statusChanged)).toBe(true)

    // First dispose removes every registered handler
    dispose()
    expect(ipc.getRegisteredChannels()).toEqual([])

    // Second dispose is a safe no-op
    expect(() => dispose()).not.toThrow()
    expect(ipc.getRegisteredChannels()).toEqual([])

    // After dispose, config updates no longer broadcast to stale listeners
    const countAfterDispose = sentEvents.length
    await services.configService.update({ theme: 'light' })
    expect(sentEvents.length).toBe(countAfterDispose)

    services.updateService.dispose()
    await services.workspaceStateService.flush()
  })

  it('rolls back previously registered handlers when registration throws midway', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'wiki-main-ipc-rollback-'))
    tempDirs.push(dir)
    const services = await createTempServices(dir)
    const ipc = createTrackingIpcMain({ failOnCall: 10 })

    expect(() => registerMainIpc(createBaseRegisterOptions(ipc.ipcMain, services))).toThrow(
      'Simulated registration failure'
    )

    expect(ipc.getRegisteredChannels()).toEqual([])

    services.updateService.dispose()
    await services.workspaceStateService.flush()
  })
})
