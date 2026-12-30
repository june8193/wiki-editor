import { describe, expect, it, vi } from 'vitest'
import type { DocumentBuffer, SharedBufferHubEvent } from '@shared/documentBuffer'
import { DocumentBufferStore } from '@shared/documentBufferStore'
import { UnencodableCharactersError } from '@shared/encoding'
import type { WikiBufferApi, WikiWindowApi } from '@shared/ipc'
import type { WindowInitContext } from '@shared/window'
import { SharedDocumentBufferHub } from '@shared/sharedDocumentBufferHub'
import { createHubBufferApi } from '../test/inMemoryWikiHarness'
import { PaneTabStore } from './PaneTabStore'
import { RendererBufferSyncClient } from './RendererBufferSyncClient'

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function attachWindowClient(
  hub: SharedDocumentBufferHub,
  windowId: number,
  windowApi?: WikiWindowApi,
  loadInitContext?: () => Promise<WindowInitContext | null>
) {
  const listeners = new Set<(event: SharedBufferHubEvent) => void>()
  const unsubscribeHub = hub.subscribe((event) => {
    for (const listener of listeners) {
      listener(event)
    }
  })
  const bufferApi = createHubBufferApi(hub, windowId, listeners)
  const bufferStore = new DocumentBufferStore()
  const tabStore = new PaneTabStore()
  const onError = vi.fn()
  const client = new RendererBufferSyncClient({
    bufferStore,
    tabStore,
    bufferApi,
    windowApi,
    loadInitContext,
    onError,
    onConfirmCloseDirtyTab: vi.fn()
  })

  return {
    bufferApi,
    bufferStore,
    tabStore,
    client,
    onError,
    detach: unsubscribeHub
  }
}

function createHubClientHarness(windowId = 1, windowApi?: WikiWindowApi) {
  const files = new Map<string, string>([['C:/wiki/shared.md', '# Shared']])
  const hub = new SharedDocumentBufferHub({
    initialAutoSaveConfig: { autoSave: false },
    storage: {
      readWorkspaceFile: async (filePath) => files.get(filePath) ?? '',
      writeWorkspaceFile: async (filePath, content) => {
        files.set(filePath, content)
      },
      getConfigPath: async () => 'C:/Users/test/config.json',
      readConfigRaw: async () => '{}',
      saveConfigRaw: async () => ({})
    }
  })
  return { hub, files, ...attachWindowClient(hub, windowId, windowApi) }
}

function createNormalizedFileHub(
  initialFiles: ReadonlyArray<[string, string]>,
  readConfigRaw: () => Promise<string> = async () => '{}'
) {
  const files = new Map<string, string>(initialFiles)
  const hub = new SharedDocumentBufferHub({
    initialAutoSaveConfig: { autoSave: false },
    storage: {
      readWorkspaceFile: async (filePath) => {
        const val = files.get(filePath.replace(/\\/g, '/'))
        if (val === undefined) throw new Error(`ENOENT: ${filePath}`)
        return val
      },
      writeWorkspaceFile: async (filePath, content) => {
        files.set(filePath.replace(/\\/g, '/'), content)
      },
      getConfigPath: async () => 'C:/Users/test/config.json',
      readConfigRaw,
      saveConfigRaw: async () => ({})
    }
  })
  return { files, hub }
}

function createMockWindowApi(
  role: 'main' | 'auxiliary' = 'main',
  overrides: Partial<WikiWindowApi> = {}
): WikiWindowApi {
  return {
    role,
    getInitContext: async () => ({ role, initialTabs: [] }),
    detachTabToNewWindow: async () => ({ windowId: 99 }),
    startTabDrag: async (input) => ({
      dragSessionId: 'drag-1',
      sourceWindowId: 1,
      paneId: input.paneId,
      tabId: input.tabId,
      payload: input.payload,
      outcome: 'pending'
    }),
    updateTabDragOutcome: async () => null,
    acceptTabDragDrop: async () => ({ accepted: false, reason: 'no-active-drag' }),
    endTabDrag: async () => ({ detached: false, outcome: 'cancelled' }),
    onTabDragStateChanged: () => () => undefined,
    closeCurrent: async () => undefined,
    onCloseRequested: () => () => undefined,
    resolveCloseRequest: async () => undefined,
    setCloseFlushEnabled: async () => undefined,
    ...overrides
  }
}

describe('RendererBufferSyncClient race guards', () => {
  it('does not re-insert a closed buffer into local bufferStore when an in-flight updateContent settles', async () => {
    const { hub, bufferApi, bufferStore, tabStore, client } = createHubClientHarness(1)
    const stop = client.start()

    try {
      await client.openWorkspaceFile({
        name: 'shared.md',
        path: 'C:/wiki/shared.md',
        relativePath: 'shared.md',
        kind: 'file'
      })
      // Keep a remote window open on shared.md so latestHubBuffers keeps the entry after Win1 closes
      await hub.openWorkspaceFile('C:/wiki/shared.md', 'shared.md', undefined, 2)
      hub.syncWindowTabs(2, ['c:/wiki/shared.md'])
      hub.syncWindowTabs(1, ['c:/wiki/shared.md'])

      const deferredUpdate = createDeferred<void>()
      const origUpdate = bufferApi.updateContent.bind(bufferApi)
      bufferApi.updateContent = async (key, nextContent) => {
        await deferredUpdate.promise
        return origUpdate(key, nextContent)
      }

      client.updateBufferContent('c:/wiki/shared.md', '# Edited before close')
      const tab = tabStore.getSnapshot().panes.primary.tabs[0]
      client.forceCloseTab('primary', tab.id)
      expect(bufferStore.hasBuffer('c:/wiki/shared.md')).toBe(false)

      deferredUpdate.resolve()
      await new Promise((resolve) => setTimeout(resolve, 10))

      expect(bufferStore.hasBuffer('c:/wiki/shared.md')).toBe(false)
    } finally {
      stop()
      hub.dispose()
    }
  })

  it('orders immediate updateBufferContent and save behind async openCreatedFile IPC', async () => {
    const { hub, files, bufferApi, tabStore, client } = createHubClientHarness(1)
    const stop = client.start()

    try {
      const openGate = createDeferred()
      const origOpen = bufferApi.openWorkspaceFile.bind(bufferApi)
      bufferApi.openWorkspaceFile = async (filePath, name, initialContent) => {
        await openGate.promise
        return origOpen(filePath, name, initialContent)
      }

      const createdEntry = {
        name: 'fresh.md',
        path: 'C:/wiki/fresh.md',
        relativePath: 'fresh.md',
        kind: 'file' as const
      }
      client.openCreatedFile(createdEntry)
      client.updateBufferContent('c:/wiki/fresh.md', '# First line on new file')
      const createdTab = tabStore.getSnapshot().panes.primary.tabs[0]
      const savePromise = client.saveAndCloseTab('primary', createdTab.id)

      openGate.resolve()
      const saved = await savePromise

      expect(saved).toBe(true)
      expect(files.get('C:/wiki/fresh.md')).toBe('# First line on new file')
    } finally {
      stop()
      hub.dispose()
    }
  })

  it('redirects in-flight openWorkspaceFile to the remapped key when another window renames concurrently', async () => {
    const win1 = createHubClientHarness(1)
    const { hub, files } = win1
    files.set('C:/wiki/a.md', '# Original A')

    const stop1 = win1.client.start()
    const win2 = attachWindowClient(hub, 2)
    const stop2 = win2.client.start()

    try {
      await win1.client.openWorkspaceFile({
        name: 'a.md',
        path: 'C:/wiki/a.md',
        relativePath: 'a.md',
        kind: 'file'
      })
      hub.syncWindowTabs(1, ['c:/wiki/a.md'])

      const openGate = createDeferred<Awaited<ReturnType<WikiBufferApi['openWorkspaceFile']>>>()
      win2.bufferApi.openWorkspaceFile = async () => openGate.promise

      const preRenameBuf = await hub.openWorkspaceFile('C:/wiki/a.md', 'a.md', undefined, 2)
      const openWin2Promise = win2.client.openWorkspaceFile({
        name: 'a.md',
        path: 'C:/wiki/a.md',
        relativePath: 'a.md',
        kind: 'file'
      })

      files.delete('C:/wiki/a.md')
      files.set('C:/wiki/b.md', '# Original A')
      hub.syncRenamedPath('C:/wiki/a.md', 'C:/wiki/b.md')

      openGate.resolve(preRenameBuf)
      await openWin2Promise
      await new Promise((resolve) => setTimeout(resolve, 10))

      expect(win2.tabStore.getBufferKeys()).toEqual(['c:/wiki/b.md'])
      expect(win2.bufferStore.hasBuffer('c:/wiki/b.md')).toBe(true)
      expect(win2.bufferStore.hasBuffer('c:/wiki/a.md')).toBe(false)
    } finally {
      stop1()
      stop2()
      win1.detach()
      win2.detach()
      hub.dispose()
    }
  })

  it('preserves unsynced local edits, surfaces onError, and retries updateContent before save when IPC fails', async () => {
    const { hub, files, bufferApi, bufferStore, tabStore, client, onError } =
      createHubClientHarness(1)
    const stop = client.start()

    try {
      await client.openWorkspaceFile({
        name: 'shared.md',
        path: 'C:/wiki/shared.md',
        relativePath: 'shared.md',
        kind: 'file'
      })
      hub.syncWindowTabs(1, ['c:/wiki/shared.md'])

      const origUpdate = bufferApi.updateContent.bind(bufferApi)
      bufferApi.updateContent = async () => {
        throw new Error('IPC update failed')
      }

      client.updateBufferContent('c:/wiki/shared.md', '# Unsynced edit')
      await new Promise((resolve) => setTimeout(resolve, 10))

      expect(onError).toHaveBeenCalled()
      expect(bufferStore.getBuffer('c:/wiki/shared.md')?.content).toBe('# Unsynced edit')
      expect(bufferStore.getBuffer('c:/wiki/shared.md')?.isDirty).toBe(true)

      const tab = tabStore.getSnapshot().panes.primary.tabs[0]
      expect(await client.saveAndCloseTab('primary', tab.id)).toBe(false)
      expect(tabStore.getBufferKeys()).toEqual(['c:/wiki/shared.md'])

      bufferApi.updateContent = origUpdate
      expect(await client.saveAndCloseTab('primary', tab.id)).toBe(true)
      expect(files.get('C:/wiki/shared.md')).toBe('# Unsynced edit')
    } finally {
      stop()
      hub.dispose()
    }
  })

  it('re-pushes unsynced local edits after an earlier updateContent failure before detaching a tab', async () => {
    const detachTabCalls: unknown[] = []
    let hubRef!: SharedDocumentBufferHub
    const windowApi = createMockWindowApi('main', {
      detachTabToNewWindow: async (payload) => {
        detachTabCalls.push(payload)
        if ('bufferKey' in payload) {
          hubRef.registerPendingTransfer(2, payload.bufferKey)
        }
        return { windowId: 2 }
      }
    })
    const { hub, bufferApi, bufferStore, tabStore, client, onError } = createHubClientHarness(
      1,
      windowApi
    )
    hubRef = hub
    const stop = client.start()

    try {
      await client.openWorkspaceFile({
        name: 'shared.md',
        path: 'C:/wiki/shared.md',
        relativePath: 'shared.md',
        kind: 'file'
      })
      hub.syncWindowTabs(1, ['c:/wiki/shared.md'])

      const origUpdate = bufferApi.updateContent.bind(bufferApi)
      bufferApi.updateContent = async () => {
        throw new Error('IPC update failed')
      }

      client.updateBufferContent('c:/wiki/shared.md', '# Unsynced detach edit')
      await new Promise((resolve) => setTimeout(resolve, 10))
      expect(onError).toHaveBeenCalled()
      expect(hub.getSnapshot().buffers['c:/wiki/shared.md']?.content).toBe('# Shared')

      const tab = tabStore.getSnapshot().panes.primary.tabs[0]

      // While updateContent continues failing, detach must abort and preserve the source tab
      await client.detachTabToNewWindow('primary', tab.id)
      expect(detachTabCalls).toHaveLength(0)
      expect(tabStore.getBufferKeys()).toEqual(['c:/wiki/shared.md'])

      // Once IPC recovers, detach flushes the unsynced local edit to the hub before detaching
      bufferApi.updateContent = origUpdate
      await client.detachTabToNewWindow('primary', tab.id)
      expect(detachTabCalls).toHaveLength(1)
      expect(hub.getSnapshot().buffers['c:/wiki/shared.md']?.content).toBe('# Unsynced detach edit')
      expect(hub.getSnapshot().buffers['c:/wiki/shared.md']?.isDirty).toBe(true)
      expect(bufferStore.hasBuffer('c:/wiki/shared.md')).toBe(false)
      expect(tabStore.getBufferKeys()).toEqual([])
    } finally {
      stop()
      hub.dispose()
    }
  })

  it('releases pending-open owner claims when renderer unmounts mid-open before webContents destroys', async () => {
    const { hub, files, detach } = createHubClientHarness(1)
    const win2 = attachWindowClient(hub, 2)
    const stop2 = win2.client.start()

    try {
      files.set('C:/wiki/solo.md', '# Solo')
      const replyGate = createDeferred<Awaited<ReturnType<WikiBufferApi['openWorkspaceFile']>>>()
      const origOpen2 = win2.bufferApi.openWorkspaceFile.bind(win2.bufferApi)
      win2.bufferApi.openWorkspaceFile = async (filePath, name, initialContent) => {
        await origOpen2(filePath, name, initialContent)
        return replyGate.promise
      }

      const openPromise = win2.client.openWorkspaceFile({
        name: 'solo.md',
        path: 'C:/wiki/solo.md',
        relativePath: 'solo.md',
        kind: 'file'
      })
      await new Promise((resolve) => setTimeout(resolve, 10))
      expect(hub.getSnapshot().buffers['c:/wiki/solo.md']).toBeDefined()

      // Unmount win2 mid-open (without destroying BrowserWindow); orphan buffer should clear
      stop2()
      await new Promise((resolve) => setTimeout(resolve, 10))
      expect(hub.getSnapshot().buffers['c:/wiki/solo.md']).toBeUndefined()

      replyGate.resolve({
        key: 'c:/wiki/solo.md',
        kind: 'workspace',
        contentKind: 'text',
        path: 'C:/wiki/solo.md',
        name: 'solo.md',
        content: '# Solo',
        savedContent: '# Solo',
        encoding: 'utf-8',
        savedEncoding: 'utf-8',
        isDirty: false,
        version: 1,
        isSaving: false
      })
      await openPromise
      await new Promise((resolve) => setTimeout(resolve, 10))
      expect(hub.getSnapshot().buffers['c:/wiki/solo.md']).toBeUndefined()
    } finally {
      detach()
      win2.detach()
      hub.dispose()
    }
  })

  it('skips opening a dangling tab when buffers-closed arrives while openWorkspaceFile reply is in flight', async () => {
    const win1 = createHubClientHarness(1)
    const { hub, files } = win1
    files.set('C:/wiki/doomed.md', '# Doomed')
    const stop1 = win1.client.start()
    const win2 = attachWindowClient(hub, 2)
    const stop2 = win2.client.start()

    try {
      await win1.client.openWorkspaceFile({
        name: 'doomed.md',
        path: 'C:/wiki/doomed.md',
        relativePath: 'doomed.md',
        kind: 'file'
      })
      hub.syncWindowTabs(1, ['c:/wiki/doomed.md'])

      const replyGate = createDeferred<Awaited<ReturnType<WikiBufferApi['openWorkspaceFile']>>>()
      const origOpen2 = win2.bufferApi.openWorkspaceFile.bind(win2.bufferApi)
      win2.bufferApi.openWorkspaceFile = async (filePath, name, initialContent) => {
        const opened = await origOpen2(filePath, name, initialContent)
        await replyGate.promise
        return opened
      }

      const openWin2Promise = win2.client.openWorkspaceFile({
        name: 'doomed.md',
        path: 'C:/wiki/doomed.md',
        relativePath: 'doomed.md',
        kind: 'file'
      })
      await new Promise((resolve) => setTimeout(resolve, 10))

      // While Win2 is still awaiting its open reply, Win1 deletes doomed.md (broadcasting buffers-closed)
      files.delete('C:/wiki/doomed.md')
      hub.syncDeletedPath('C:/wiki/doomed.md')
      await new Promise((resolve) => setTimeout(resolve, 10))

      replyGate.resolve({
        key: 'c:/wiki/doomed.md',
        kind: 'workspace',
        contentKind: 'text',
        path: 'C:/wiki/doomed.md',
        name: 'doomed.md',
        content: '# Doomed',
        savedContent: '# Doomed',
        encoding: 'utf-8',
        savedEncoding: 'utf-8',
        isDirty: false,
        version: 1,
        isSaving: false
      })
      await openWin2Promise
      await new Promise((resolve) => setTimeout(resolve, 10))

      expect(win2.tabStore.getBufferKeys()).toEqual([])
      expect(win2.bufferStore.hasBuffer('c:/wiki/doomed.md')).toBe(false)
    } finally {
      stop1()
      stop2()
      win1.detach()
      win2.detach()
      hub.dispose()
    }
  })

  it('aggregates dirty workspace buffers across windows, saves them on switch, clears remote workspace tabs, and keeps config.json open', async () => {
    const files = new Map<string, string>([
      ['C:/wiki/main.md', '# Main'],
      ['C:/wiki/aux-only.md', '# Aux Only']
    ])
    let failWriteForAux = true
    let savedConfigRaw = '{}'
    const hub = new SharedDocumentBufferHub({
      initialAutoSaveConfig: { autoSave: false },
      storage: {
        readWorkspaceFile: async (filePath) => files.get(filePath) ?? '',
        writeWorkspaceFile: async (filePath, content) => {
          if (failWriteForAux && filePath.includes('aux-only.md')) {
            throw new Error('Disk write error')
          }
          files.set(filePath, content)
        },
        getConfigPath: async () => 'C:/Users/test/config.json',
        readConfigRaw: async () => savedConfigRaw,
        saveConfigRaw: async (raw) => {
          savedConfigRaw = raw
          return JSON.parse(raw)
        }
      }
    })

    const win1 = attachWindowClient(hub, 1)
    const win2 = attachWindowClient(hub, 2)
    const stop1 = win1.client.start()
    const stop2 = win2.client.start()

    try {
      // Win1 opens only config.json (no workspace tabs!) and marks config dirty
      await win1.client.openConfigDocument()
      await new Promise((resolve) => setTimeout(resolve, 10))
      const configKey = win1.tabStore.getBufferKeys()[0]
      win1.client.updateBufferContent(configKey, '{"autoSave":false,"theme":"dark"}')

      // Win2 opens aux-only.md and edits it dirty
      await win2.client.openWorkspaceFile({
        name: 'aux-only.md',
        path: 'C:/wiki/aux-only.md',
        relativePath: 'aux-only.md',
        kind: 'file'
      })
      win2.client.updateBufferContent('c:/wiki/aux-only.md', '# Aux Dirty Edit')
      await new Promise((resolve) => setTimeout(resolve, 10))

      // Workspace summary from Win1 must see aux-only.md and ignore dirty config.json
      expect(win1.client.getDirtyWorkspaceSummary()).toBe('aux-only.md')

      // Failed save returns false and reports error in Win1
      expect(await win1.client.ensureAllWorkspaceBuffersSaved()).toBe(false)
      expect(win1.onError).toHaveBeenCalledWith('Disk write error', expect.any(Error))

      // Retry succeeds, saves aux-only.md without touching config.json
      failWriteForAux = false
      expect(await win1.client.ensureAllWorkspaceBuffersSaved()).toBe(true)
      expect(files.get('C:/wiki/aux-only.md')).toBe('# Aux Dirty Edit')
      expect(win1.client.getDirtyWorkspaceSummary()).toBeNull()
      expect(win1.bufferStore.getBuffer(configKey)?.isDirty).toBe(true)

      // clearWorkspaceBuffers clears workspace buffers across Win2 even when Win1 holds only config.json
      win1.client.clearWorkspaceBuffers()
      await new Promise((resolve) => setTimeout(resolve, 10))
      expect(win2.tabStore.getBufferKeys()).toEqual([])
      expect(hub.getSnapshot().buffers['c:/wiki/aux-only.md']).toBeUndefined()
      expect(win1.tabStore.getBufferKeys()).toEqual([configKey])
    } finally {
      stop1()
      stop2()
      win1.detach()
      win2.detach()
      hub.dispose()
    }
  })

  it('scopes close dirty checks exclusively for auxiliary windows and globally for main windows', async () => {
    const files = new Map<string, string>([
      ['C:/wiki/shared.md', '# Shared'],
      ['C:/wiki/aux-sole.md', '# Aux Sole'],
      ['C:/wiki/main-clean.md', '# Main Clean']
    ])
    let failConfigSave = true
    let savedConfigRaw = '{"autoSave":false}'
    const hub = new SharedDocumentBufferHub({
      initialAutoSaveConfig: { autoSave: false },
      storage: {
        readWorkspaceFile: async (filePath) => files.get(filePath) ?? '',
        writeWorkspaceFile: async (filePath, content) => {
          files.set(filePath, content)
        },
        getConfigPath: async () => 'C:/Users/test/config.json',
        readConfigRaw: async () => savedConfigRaw,
        saveConfigRaw: async (raw) => {
          if (failConfigSave) {
            throw new Error('Config write failure')
          }
          savedConfigRaw = raw
          return JSON.parse(raw)
        }
      }
    })

    const win1 = attachWindowClient(hub, 1, createMockWindowApi('main'))
    const win2 = attachWindowClient(hub, 2, createMockWindowApi('auxiliary'))
    const stop1 = win1.client.start()
    const stop2 = win2.client.start()

    try {
      await win1.client.openWorkspaceFile({
        name: 'main-clean.md',
        path: 'C:/wiki/main-clean.md',
        relativePath: 'main-clean.md',
        kind: 'file'
      })
      await win1.client.openWorkspaceFile({
        name: 'shared.md',
        path: 'C:/wiki/shared.md',
        relativePath: 'shared.md',
        kind: 'file'
      })
      win1.client.syncWindowTabs(win1.tabStore.getBufferKeys())

      await win2.client.openWorkspaceFile({
        name: 'shared.md',
        path: 'C:/wiki/shared.md',
        relativePath: 'shared.md',
        kind: 'file'
      })
      await win2.client.openWorkspaceFile({
        name: 'aux-sole.md',
        path: 'C:/wiki/aux-sole.md',
        relativePath: 'aux-sole.md',
        kind: 'file'
      })
      await win2.client.openConfigDocument()
      win2.client.syncWindowTabs(win2.tabStore.getBufferKeys())
      await new Promise((resolve) => setTimeout(resolve, 10))

      const configKey = win2.tabStore.getBufferKeys().find((key) => key.endsWith('config.json'))!
      // Shared dirty buffer open in both Main & Aux does NOT make Aux close prompt
      win2.client.updateBufferContent('c:/wiki/shared.md', '# Shared Dirty')
      await new Promise((resolve) => setTimeout(resolve, 10))
      expect(win2.client.getDirtyCloseSummary()).toBeNull()
      // Main still sees global dirty shared.md
      expect(win1.client.getDirtyCloseSummary()).toBe('shared.md')

      // Aux sole dirty config.json triggers Aux close prompt AND Main close prompt
      win2.client.updateBufferContent(configKey, '{"autoSave":false,"theme":"dark"}')
      await new Promise((resolve) => setTimeout(resolve, 10))
      expect(win2.client.getDirtyCloseSummary()).toBe('config.json')
      expect(win1.client.getDirtyCloseSummary()).toBe('shared.md 외 1개')

      // Saving from Main saves shared.md cleanly, fails on config.json -> surfaces error on Main
      expect(await win1.client.ensureCloseBuffersSaved()).toBe(false)
      expect(files.get('C:/wiki/shared.md')).toBe('# Shared Dirty')
      expect(win1.onError).toHaveBeenCalledWith('Config write failure', expect.any(Error))

      failConfigSave = false
      expect(await win1.client.ensureCloseBuffersSaved()).toBe(true)
      expect(savedConfigRaw).toBe('{"autoSave":false,"theme":"dark"}')
      expect(win1.client.getDirtyCloseSummary()).toBeNull()
      expect(win2.client.getDirtyCloseSummary()).toBeNull()
    } finally {
      stop1()
      stop2()
      win1.detach()
      win2.detach()
      hub.dispose()
    }
  })

  it('scopes dirty summary/save to targetPaths and force-syncs or closes discarded buffers across windows without flushing stale local edits', async () => {
    const { files, hub } = createNormalizedFileHub([
      ['C:/wiki/target.md', '# Target Disk'],
      ['C:/wiki/other.md', '# Other Disk'],
      ['C:/wiki/untracked.md', '# Untracked Disk']
    ])

    const win1 = attachWindowClient(hub, 1, createMockWindowApi('main'))
    const win2 = attachWindowClient(hub, 2, createMockWindowApi('auxiliary'))
    const stop1 = win1.client.start()
    const stop2 = win2.client.start()

    try {
      await win1.client.openWorkspaceFile({
        name: 'target.md',
        path: 'C:/wiki/target.md',
        relativePath: 'target.md',
        kind: 'file'
      })
      await win1.client.openWorkspaceFile({
        name: 'other.md',
        path: 'C:/wiki/other.md',
        relativePath: 'other.md',
        kind: 'file'
      })
      await win1.client.openWorkspaceFile({
        name: 'untracked.md',
        path: 'C:/wiki/untracked.md',
        relativePath: 'untracked.md',
        kind: 'file'
      })
      win1.client.syncWindowTabs(win1.tabStore.getBufferKeys())

      await win2.client.openWorkspaceFile({
        name: 'target.md',
        path: 'C:/wiki/target.md',
        relativePath: 'target.md',
        kind: 'file'
      })
      await win2.client.openWorkspaceFile({
        name: 'untracked.md',
        path: 'C:/wiki/untracked.md',
        relativePath: 'untracked.md',
        kind: 'file'
      })
      win2.client.syncWindowTabs(win2.tabStore.getBufferKeys())
      await new Promise((resolve) => setTimeout(resolve, 10))

      // Dirty other.md and untracked.md while target.md is clean
      win1.client.updateBufferContent('c:/wiki/other.md', '# Other Dirty')
      win2.client.updateBufferContent('c:/wiki/untracked.md', '# Untracked Dirty')
      await new Promise((resolve) => setTimeout(resolve, 10))

      expect(win1.client.getDirtyWorkspaceSummary(['C:/wiki/target.md'])).toBeNull()
      expect(win1.client.getDirtyWorkspaceSummary(['C:/wiki/untracked.md'])).toBe('untracked.md')

      // Save only target (other.md stays dirty and unsaved)
      win2.client.updateBufferContent('c:/wiki/target.md', '# Target Dirty From Aux')
      await new Promise((resolve) => setTimeout(resolve, 10))
      expect(win1.client.getDirtyWorkspaceSummary(['C:/wiki/target.md'])).toBe('target.md')
      expect(await win1.client.ensureAllWorkspaceBuffersSaved(['C:/wiki/target.md'])).toBe(true)
      expect(files.get('C:/wiki/target.md')).toBe('# Target Dirty From Aux')
      expect(files.get('C:/wiki/other.md')).toBe('# Other Disk')
      expect(win1.bufferStore.getBuffer('c:/wiki/other.md')?.isDirty).toBe(true)

      // Edit target.md with deferred updateContent in win1, then discard without saving
      const updateGate = createDeferred<DocumentBuffer | null>()
      const origUpdate = win1.bufferApi.updateContent.bind(win1.bufferApi)
      win1.bufferApi.updateContent = async () => updateGate.promise

      win1.client.updateBufferContent('c:/wiki/target.md', '# Pending Edit 1')
      win1.client.updateBufferContent('c:/wiki/target.md', '# Pending Edit 2')

      await win1.client.prepareWorkspacePathsForDiscard(['C:/wiki/target.md'])
      files.set('C:/wiki/target.md', '# Target Restored')
      await win1.client.finishWorkspacePathsDiscard(['C:/wiki/target.md'], true)
      await new Promise((resolve) => setTimeout(resolve, 10))

      // Resolve old first updateContent promise -> chained edit 2 must NOT flush!
      win1.bufferApi.updateContent = origUpdate
      updateGate.resolve(null)
      await new Promise((resolve) => setTimeout(resolve, 10))

      expect(win1.bufferStore.getBuffer('c:/wiki/target.md')?.content).toBe('# Target Restored')
      expect(win1.bufferStore.getBuffer('c:/wiki/target.md')?.isDirty).toBe(false)
      expect(win2.bufferStore.getBuffer('c:/wiki/target.md')?.content).toBe('# Target Restored')
      expect(win2.bufferStore.getBuffer('c:/wiki/target.md')?.isDirty).toBe(false)

      // Deleting untracked.md closes dirty tabs in both win1 and win2 without prompt
      await win1.client.prepareWorkspacePathsForDiscard(['C:/wiki/untracked.md'])
      files.delete('C:/wiki/untracked.md')
      await win1.client.finishWorkspacePathsDiscard(['C:/wiki/untracked.md'], true)
      await new Promise((resolve) => setTimeout(resolve, 10))

      expect(win1.tabStore.getBufferKeys()).not.toContain('c:/wiki/untracked.md')
      expect(win2.tabStore.getBufferKeys()).not.toContain('c:/wiki/untracked.md')
      expect(win1.bufferStore.getBuffer('c:/wiki/other.md')?.isDirty).toBe(true)
    } finally {
      stop1()
      stop2()
      win1.detach()
      win2.detach()
      hub.dispose()
    }
  })

  it('opens files silently without raising errors and commits restored layouts while preserving config tabs', async () => {
    const { hub } = createNormalizedFileHub(
      [['C:/wiki/sec.md', '# Secondary']],
      async () => '{"theme":"light"}'
    )
    const win1 = attachWindowClient(hub, 1, createMockWindowApi('main'))
    const stop1 = win1.client.start()

    try {
      await win1.client.openConfigDocument()
      win1.onError.mockClear()

      const opened = await win1.client.openWorkspaceFilesSilently([
        { key: 'c:/wiki/missing.md', loadPath: 'C:\\wiki\\missing.md', name: 'missing.md' },
        { key: 'c:/wiki/sec.md', loadPath: 'C:\\wiki\\sec.md', name: 'sec.md' }
      ])
      expect(win1.onError).not.toHaveBeenCalled()
      expect([...opened.keys()]).toEqual(['c:/wiki/sec.md'])

      const committed = win1.client.commitRestoredWorkspaceLayout(
        opened.values(),
        (resolvedKeyByPathKey) => ({
          splitMode: 'single',
          splitRatio: 0.5,
          activePaneId: 'primary',
          panes: {
            primary: {
              tabs: [
                {
                  bufferKey: resolvedKeyByPathKey.get('c:/wiki/sec.md')!,
                  mode: 'preview',
                  cursor: { selectionStart: 0, selectionEnd: 0 },
                  scrollTop: 40,
                  splitPreviewRatio: 0.5
                }
              ],
              activeTabKey: resolvedKeyByPathKey.get('c:/wiki/sec.md')!
            },
            secondary: { tabs: [], activeTabKey: null }
          }
        })
      )
      expect(committed).toBe(true)
      expect(win1.tabStore.getBufferKeys()).toEqual(['c:/wiki/sec.md', 'c:/users/test/config.json'])

      stop1()
      expect(
        win1.client.commitRestoredWorkspaceLayout([], () => ({
          splitMode: 'single',
          splitRatio: 0.5,
          activePaneId: 'primary',
          panes: {
            primary: { tabs: [], activeTabKey: null },
            secondary: { tabs: [], activeTabKey: null }
          }
        }))
      ).toBe(false)
    } finally {
      win1.detach()
      hub.dispose()
    }
  })

  it('reuses injected loadInitContext without calling windowApi.getInitContext directly and deduplicates fallback calls across restarts', async () => {
    const { hub } = createNormalizedFileHub([
      ['C:/wiki/aux.md', '# Aux'],
      ['C:/wiki/fallback.md', '# Fallback']
    ])

    await hub.openWorkspaceFile('C:/wiki/aux.md', 'aux.md', undefined, 1)
    await hub.openWorkspaceFile('C:/wiki/fallback.md', 'fallback.md', undefined, 1)
    hub.syncWindowTabs(1, ['c:/wiki/aux.md', 'c:/wiki/fallback.md'])

    const getInitContextSpy = vi.fn(async (): Promise<WindowInitContext> => ({
      role: 'auxiliary',
      initialTabs: []
    }))
    const sharedLoadInitContext = vi.fn(async (): Promise<WindowInitContext> => ({
      role: 'auxiliary',
      initialTabs: [
        {
          bufferKey: 'c:/wiki/aux.md',
          mode: 'preview',
          cursor: { selectionStart: 0, selectionEnd: 0 },
          scrollTop: 25
        }
      ]
    }))

    const injectedWin = attachWindowClient(
      hub,
      2,
      createMockWindowApi('auxiliary', { getInitContext: getInitContextSpy }),
      sharedLoadInitContext
    )
    const stopInjected = injectedWin.client.start()

    try {
      await vi.waitFor(() => {
        expect(injectedWin.tabStore.getBufferKeys()).toEqual(['c:/wiki/aux.md'])
      })
      expect(sharedLoadInitContext).toHaveBeenCalledTimes(1)
      expect(getInitContextSpy).not.toHaveBeenCalled()
    } finally {
      stopInjected()
      injectedWin.detach()
    }

    const deferredInit = createDeferred<WindowInitContext>()
    const fallbackGetInitSpy = vi.fn(async () => deferredInit.promise)
    const fallbackWin = attachWindowClient(
      hub,
      3,
      createMockWindowApi('auxiliary', { getInitContext: fallbackGetInitSpy })
    )
    const stopFirst = fallbackWin.client.start()
    stopFirst()
    const stopSecond = fallbackWin.client.start()

    try {
      expect(fallbackGetInitSpy).toHaveBeenCalledTimes(1)
      deferredInit.resolve({
        role: 'auxiliary',
        initialTabs: [
          {
            bufferKey: 'c:/wiki/fallback.md',
            mode: 'raw',
            cursor: { selectionStart: 0, selectionEnd: 0 },
            scrollTop: 0
          }
        ]
      })
      await vi.waitFor(() => {
        expect(fallbackWin.tabStore.getBufferKeys()).toEqual(['c:/wiki/fallback.md'])
      })
      expect(fallbackGetInitSpy).toHaveBeenCalledTimes(1)
    } finally {
      stopSecond()
      fallbackWin.detach()
      hub.dispose()
    }
  })

  it('syncs setEncoding, reopenWithEncoding, and saveBuffer options across windows via RendererBufferSyncClient', async () => {
    const win1 = createHubClientHarness(1)
    const { hub, files } = win1
    files.set('C:/wiki/note.md', '초기 내용')
    const stop1 = win1.client.start()
    const win2 = attachWindowClient(hub, 2)
    const stop2 = win2.client.start()

    try {
      await win1.client.openWorkspaceFile({
        name: 'note.md',
        path: 'C:/wiki/note.md',
        relativePath: 'note.md',
        kind: 'file'
      })
      await win2.client.openWorkspaceFile({
        name: 'note.md',
        path: 'C:/wiki/note.md',
        relativePath: 'note.md',
        kind: 'file'
      })

      const converted = await win1.client.setEncoding('c:/wiki/note.md', 'euc-kr')
      expect(converted?.encoding).toBe('euc-kr')
      expect(converted?.isDirty).toBe(true)

      await vi.waitFor(() => {
        expect(win2.bufferStore.getBuffer('c:/wiki/note.md')?.encoding).toBe('euc-kr')
        expect(win2.bufferStore.getBuffer('c:/wiki/note.md')?.isDirty).toBe(true)
      })

      const saveResult = await win1.client.saveBuffer('c:/wiki/note.md')
      expect(saveResult.ok).toBe(true)
      expect(win2.bufferStore.getBuffer('c:/wiki/note.md')?.savedEncoding).toBe('euc-kr')
      expect(win2.bufferStore.getBuffer('c:/wiki/note.md')?.isDirty).toBe(false)

      const reopened = await win2.client.reopenWithEncoding('c:/wiki/note.md', 'utf-8')
      expect(reopened?.encoding).toBe('utf-8')
      expect(reopened?.savedEncoding).toBe('utf-8')
      expect(reopened?.isDirty).toBe(false)

      await vi.waitFor(() => {
        expect(win1.bufferStore.getBuffer('c:/wiki/note.md')?.encoding).toBe('utf-8')
      })
    } finally {
      stop1()
      stop2()
      win1.detach()
      win2.detach()
      hub.dispose()
    }
  })

  it('prompts onConfirmLossySave on manual save unencodableChars and retries with allowLossy: true only when confirmed', async () => {
    let diskContent = '초기'
    const listeners = new Set<(event: SharedBufferHubEvent) => void>()
    const hub = new SharedDocumentBufferHub({
      initialAutoSaveConfig: { autoSave: false },
      storage: {
        readWorkspaceFile: async () => diskContent,
        readWorkspaceFileWithEncoding: async () => ({ content: diskContent, encoding: 'euc-kr' }),
        writeWorkspaceFile: async (_filePath, content, options) => {
          if (options?.encoding === 'euc-kr' && content.includes('😀')) {
            if (!options.allowLossy) {
              throw new UnencodableCharactersError('euc-kr', { count: 1, samples: ['😀'] })
            }
            diskContent = content.replace(/😀/g, '?')
            return
          }
          diskContent = content
        },
        getConfigPath: async () => 'C:/Users/test/config.json',
        readConfigRaw: async () => '{}',
        saveConfigRaw: async () => ({})
      }
    })
    const unsubscribeHub = hub.subscribe((event) => {
      for (const listener of listeners) {
        listener(event)
      }
    })
    const bufferApi = createHubBufferApi(hub, 1, listeners)
    const bufferStore = new DocumentBufferStore()
    const tabStore = new PaneTabStore()
    const onError = vi.fn()
    let confirmResponse = false
    const onConfirmLossySave = vi.fn(async () => confirmResponse)
    const client = new RendererBufferSyncClient({
      bufferStore,
      tabStore,
      bufferApi,
      onError,
      onConfirmCloseDirtyTab: vi.fn(),
      onConfirmLossySave
    })
    const stop = client.start()

    try {
      await client.openWorkspaceFile({
        name: 'lossy.md',
        path: 'C:/wiki/lossy.md',
        relativePath: 'lossy.md',
        kind: 'file'
      })
      client.updateBufferContent('c:/wiki/lossy.md', '안녕 😀')

      // 1. Cancel lossy save -> no error banner, disk untouched, still dirty
      confirmResponse = false
      client.saveBufferByKey('c:/wiki/lossy.md')
      await vi.waitFor(() => {
        expect(onConfirmLossySave).toHaveBeenCalledTimes(1)
      })
      expect(onConfirmLossySave).toHaveBeenCalledWith(
        expect.objectContaining({
          encoding: 'euc-kr',
          unencodableChars: { count: 1, samples: ['😀'] }
        })
      )
      expect(onError).not.toHaveBeenCalledWith(expect.any(String), expect.anything())
      expect(diskContent).toBe('초기')
      expect(bufferStore.getBuffer('c:/wiki/lossy.md')?.isDirty).toBe(true)

      // 2. Confirm lossy save -> retries with allowLossy: true and saves '?'
      confirmResponse = true
      client.saveBufferByKey('c:/wiki/lossy.md')
      await vi.waitFor(() => {
        expect(diskContent).toBe('안녕 ?')
      })
      expect(bufferStore.getBuffer('c:/wiki/lossy.md')?.isDirty).toBe(false)
    } finally {
      stop()
      unsubscribeHub()
      hub.dispose()
    }
  })

  it('batch-closes tabs via requestCloseOtherTabs / requestCloseAllTabs / requestCloseTabs with last-reference dirty detection, single prompt summary, auto-save pause, and sequential save abort', async () => {
    const files = new Map<string, string>([
      ['C:/wiki/keep.md', '# Keep'],
      ['C:/wiki/dirty1.md', '# Dirty 1'],
      ['C:/wiki/dirty2.md', '# Dirty 2'],
      ['C:/wiki/shared-pane.md', '# Shared Pane'],
      ['C:/wiki/shared-win.md', '# Shared Win'],
      ['C:/wiki/clean.md', '# Clean']
    ])
    let failWritePath: string | null = null
    const hub = new SharedDocumentBufferHub({
      initialAutoSaveConfig: { autoSave: false },
      storage: {
        readWorkspaceFile: async (filePath) => files.get(filePath) ?? '',
        writeWorkspaceFile: async (filePath, content) => {
          if (failWritePath === filePath) {
            throw new Error('Disk write failed')
          }
          files.set(filePath, content)
        },
        getConfigPath: async () => 'C:/Users/test/config.json',
        readConfigRaw: async () => '{}',
        saveConfigRaw: async () => ({})
      }
    })

    const w1 = attachWindowClient(hub, 1)
    const w2 = attachWindowClient(hub, 2)
    const setAutoSavePausedSpy = vi.spyOn(w1.bufferApi, 'setAutoSavePaused')
    const onConfirm1 = vi.fn()
    // Replace client1 with a spyable onConfirmCloseDirtyTab
    const client1 = new RendererBufferSyncClient({
      bufferStore: w1.bufferStore,
      tabStore: w1.tabStore,
      bufferApi: w1.bufferApi,
      onError: w1.onError,
      onConfirmCloseDirtyTab: onConfirm1
    })

    const stop1 = client1.start()
    const stop2 = w2.client.start()

    try {
      // Open shared-win.md in window 2 so it has a reference in another window
      await w2.client.openWorkspaceFile({
        name: 'shared-win.md',
        path: 'C:/wiki/shared-win.md',
        relativePath: 'shared-win.md',
        kind: 'file'
      })

      // Open tabs in window 1 primary
      const keep = (await client1.openWorkspaceFile({
        name: 'keep.md',
        path: 'C:/wiki/keep.md',
        relativePath: 'keep.md',
        kind: 'file'
      }))!
      const dirty1 = (await client1.openWorkspaceFile({
        name: 'dirty1.md',
        path: 'C:/wiki/dirty1.md',
        relativePath: 'dirty1.md',
        kind: 'file'
      }))!
      const dirty2 = (await client1.openWorkspaceFile({
        name: 'dirty2.md',
        path: 'C:/wiki/dirty2.md',
        relativePath: 'dirty2.md',
        kind: 'file'
      }))!
      const sharedPane = (await client1.openWorkspaceFile({
        name: 'shared-pane.md',
        path: 'C:/wiki/shared-pane.md',
        relativePath: 'shared-pane.md',
        kind: 'file'
      }))!
      const sharedWin = (await client1.openWorkspaceFile({
        name: 'shared-win.md',
        path: 'C:/wiki/shared-win.md',
        relativePath: 'shared-win.md',
        kind: 'file'
      }))!
      const clean = (await client1.openWorkspaceFile({
        name: 'clean.md',
        path: 'C:/wiki/clean.md',
        relativePath: 'clean.md',
        kind: 'file'
      }))!
      // Also open a Diff tab in primary and shared-pane.md in secondary
      w1.tabStore.openDiffTab({
        kind: 'unstaged',
        path: 'clean.md',
        status: 'M'
      })
      w1.tabStore.openTab(sharedPane.buffer.key, { paneId: 'secondary' })

      // Make dirty1, dirty2, sharedPane, sharedWin dirty
      client1.updateBufferContent(dirty1.buffer.key, '# Dirty 1 edited')
      client1.updateBufferContent(dirty2.buffer.key, '# Dirty 2 edited')
      client1.updateBufferContent(sharedPane.buffer.key, '# Shared Pane edited')
      client1.updateBufferContent(sharedWin.buffer.key, '# Shared Win edited')

      // Wait for window 2 tab count sync
      await vi.waitFor(() => {
        expect(w1.bufferStore.getBuffer(sharedWin.buffer.key)?.isDirty).toBe(true)
      })

      // 1) Closing tabs that have no last-reference dirty buffers (clean, diff, sharedPane, sharedWin) closes immediately without prompt
      client1.requestCloseTabs('primary', [sharedPane.tab.id, sharedWin.tab.id, clean.tab.id])
      expect(onConfirm1).not.toHaveBeenCalled()
      expect(w1.tabStore.getSnapshot().panes.primary.tabs.map((t) => t.id)).toEqual([
        keep.tab.id,
        dirty1.tab.id,
        dirty2.tab.id,
        expect.any(String)
      ])

      // 2) requestCloseOtherTabs keeping keep.md -> dirty1 & dirty2 are last-reference dirty buffers (2 total)
      client1.requestCloseOtherTabs('primary', keep.tab.id)
      expect(setAutoSavePausedSpy).toHaveBeenCalledWith(true)
      expect(onConfirm1).toHaveBeenCalledTimes(1)
      const prompt = onConfirm1.mock.calls[0][0]
      expect(prompt.dirtyCount).toBe(2)
      expect(prompt.dirtySummary).toBe('dirty1.md 외 1개')

      // 3) Sequential save failure on dirty2 aborts closing (dirty1 saved, dirty2 fails -> no tabs closed)
      failWritePath = 'C:/wiki/dirty2.md'
      const aborted = await prompt.saveAndClose()
      expect(aborted).toBe(false)
      expect(files.get('C:/wiki/dirty1.md')).toBe('# Dirty 1 edited')
      expect(w1.tabStore.getSnapshot().panes.primary.tabs).toHaveLength(4)

      // 4) Retry saveAndClose after fixing write error -> saves dirty2 and closes all other tabs
      failWritePath = null
      const saved = await prompt.saveAndClose()
      expect(saved).toBe(true)
      expect(files.get('C:/wiki/dirty2.md')).toBe('# Dirty 2 edited')
      expect(w1.tabStore.getSnapshot().panes.primary.tabs.map((t) => t.id)).toEqual([keep.tab.id])

      // 5) requestCloseAllTabs on primary with dirty keep.md -> prompts with dirtyCount 1, discardAndClose closes all
      onConfirm1.mockClear()
      client1.updateBufferContent(keep.buffer.key, '# Keep edited')
      client1.requestCloseAllTabs('primary')
      expect(onConfirm1).toHaveBeenCalledTimes(1)
      const allPrompt = onConfirm1.mock.calls[0][0]
      expect(allPrompt.dirtyCount).toBe(1)
      expect(allPrompt.dirtySummary).toBe('keep.md')
      allPrompt.discardAndClose()
      // Primary was emptied -> secondary (shared-pane.md) promoted to primary
      expect(w1.tabStore.getSnapshot().splitMode).toBe('single')
      expect(w1.tabStore.getSnapshot().panes.primary.tabs).toHaveLength(1)
    } finally {
      stop1()
      stop2()
      w1.detach()
      w2.detach()
      hub.dispose()
    }
  })
})
