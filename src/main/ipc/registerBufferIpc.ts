import type { AutoSaveConfig } from '@shared/bufferAutoSaveScheduler'
import {
  EMPTY_SHARED_BUFFER_SNAPSHOT,
  type SharedBufferStateSnapshot,
  type SyncWindowTabsOptions
} from '@shared/documentBuffer'
import { BUFFER_IPC_CHANNELS } from '@shared/ipc'
import { WIKI_IPC_CONTRACT } from '@shared/ipcContract'
import { SharedDocumentBufferHub } from '@shared/sharedDocumentBufferHub'
import type { ConfigService } from '../config/ConfigService'
import type { LogService } from '../logging/LogService'
import type { WorkspaceFsService } from '../workspace/WorkspaceFsService'
import { createIpcDispatcher } from './ipcDispatcher'
import {
  broadcastIpcEvent,
  type IpcMainLike,
  type IpcSessionSource,
  subscribeIpcSessions,
  type WebContentsLike
} from './ipcHelpers'

export interface BufferWebContentsLike extends WebContentsLike {
  id?: number
  once?: (eventName: 'destroyed', listener: () => void) => void
}

export interface CreateSharedDocumentBufferHubDependencies {
  workspaceService: WorkspaceFsService
  configService: ConfigService
  logService?: LogService
  initialAutoSaveConfig?: AutoSaveConfig
}

export interface BufferIpcSession {
  hub: SharedDocumentBufferHub
  getTargets: () => BufferWebContentsLike[]
  resolveWindowId?: (sender: BufferWebContentsLike | undefined) => number | undefined
  syncWindowTabs?: (
    windowId: number,
    bufferKeys: readonly string[],
    options?: SyncWindowTabsOptions
  ) => SharedBufferStateSnapshot
}

export type BufferIpcSessionSource = IpcSessionSource<BufferIpcSession, BufferWebContentsLike>

export interface RegisterBufferIpcDependencies {
  ipcMain: IpcMainLike
  configService: ConfigService
  sessionSource: BufferIpcSessionSource
  logService?: LogService
}

let nextFallbackHubWindowId = 1
const assignedHubWindowIds = new WeakMap<object, number>()
const registeredHubTeardowns = new WeakMap<SharedDocumentBufferHub, WeakSet<object>>()

/**
 * Resolves a stable hub window identifier for a BrowserWindow WebContents and binds
 * automatic hub cleanup when that WebContents is destroyed.
 */
export function trackHubWindowWebContents(
  hub: SharedDocumentBufferHub,
  webContents: BufferWebContentsLike,
  fallbackId?: number
): number {
  let windowId = assignedHubWindowIds.get(webContents)
  if (windowId === undefined) {
    windowId =
      typeof webContents.id === 'number'
        ? webContents.id
        : typeof fallbackId === 'number'
          ? fallbackId
          : nextFallbackHubWindowId++
    assignedHubWindowIds.set(webContents, windowId)
  }

  let hubSenders = registeredHubTeardowns.get(hub)
  if (!hubSenders) {
    hubSenders = new WeakSet<object>()
    registeredHubTeardowns.set(hub, hubSenders)
  }
  if (!hubSenders.has(webContents)) {
    hubSenders.add(webContents)
    const trackedWindowId = windowId
    webContents.once?.('destroyed', () => {
      hub.unregisterWindow(trackedWindowId)
    })
  }

  return windowId
}

/**
 * Creates the main-process SharedDocumentBufferHub backed by workspace and config storage.
 */
export function createSharedDocumentBufferHub({
  workspaceService,
  configService,
  logService,
  initialAutoSaveConfig
}: CreateSharedDocumentBufferHubDependencies): SharedDocumentBufferHub {
  return new SharedDocumentBufferHub({
    initialAutoSaveConfig,
    storage: {
      readWorkspaceFile: (filePath) => workspaceService.readFile(filePath),
      readWorkspaceFileWithEncoding: (filePath, encoding) =>
        workspaceService.readFileWithEncoding(filePath, encoding),
      writeWorkspaceFile: (filePath, content, options) =>
        workspaceService.writeFile(filePath, content, options),
      readWorkspaceDirectory: (dirPath) => workspaceService.readDir(dirPath),
      getConfigPath: () => Promise.resolve(configService.getConfigPath()),
      readConfigRaw: () => configService.readRaw(),
      saveConfigRaw: (raw) => configService.saveRaw(raw)
    },
    logError: (message, details) => {
      void logService?.error('ipc', message, { data: details })
    }
  })
}

/**
 * Registers main-process IPC handlers for shared document buffers and broadcasts hub updates
 * to each session's active renderer BrowserWindow targets.
 */
export function registerBufferIpc({
  ipcMain,
  configService,
  sessionSource,
  logService
}: RegisterBufferIpcDependencies): () => void {
  const unsubscribeSessions = subscribeIpcSessions(
    sessionSource,
    (session) => session.hub,
    (session) =>
      session.hub.subscribe((hubEvent) => {
        broadcastIpcEvent(session.getTargets, BUFFER_IPC_CHANNELS.event, hubEvent)
      })
  )

  const unsubscribeConfig = configService.onChanged((config) => {
    sessionSource.forEachSession((session) => {
      session.hub.setAutoSaveConfig({
        autoSave: config.autoSave,
        autoSaveDelayMs: config.autoSaveDelayMs
      })
      void session.hub.refreshCleanConfig().catch(() => undefined)
    })
  })

  const dispatch = createIpcDispatcher(ipcMain, {
    resolveContext: (sender) => {
      const bufferSender = sender as BufferWebContentsLike | undefined
      const session = sessionSource.resolveSession(bufferSender)
      const windowId = session
        ? session.resolveWindowId
          ? session.resolveWindowId(bufferSender)
          : bufferSender
            ? trackHubWindowWebContents(session.hub, bufferSender)
            : undefined
        : undefined
      const ctx = session ? { session, windowId } : undefined
      return {
        ctx,
        requireContext: () => {
          if (!ctx) {
            throw new Error('Unknown window session')
          }
          return ctx
        }
      }
    },
    logService
  })

  const unregisterHandlers = dispatch(WIKI_IPC_CONTRACT.buffer, {
    getSnapshot: ({ ctx }) => (ctx ? ctx.session.hub.getSnapshot(ctx.windowId) : EMPTY_SHARED_BUFFER_SNAPSHOT),
    openWorkspaceFile: ({ requireContext }, filePath, name, initialContent) => {
      const ctx = requireContext()
      return ctx.session.hub.openWorkspaceFile(filePath, name, initialContent, ctx.windowId)
    },
    openConfigDocument: ({ requireContext }) => {
      const ctx = requireContext()
      return ctx.session.hub.openConfigDocument(ctx.windowId)
    },
    refreshCleanConfig: ({ ctx }) => (ctx ? ctx.session.hub.refreshCleanConfig() : null),
    updateContent: ({ ctx }, key, nextContent) =>
      ctx ? ctx.session.hub.updateContent(key, nextContent) : null,
    setEncoding: ({ ctx }, key, encoding) => (ctx ? ctx.session.hub.setEncoding(key, encoding) : null),
    reopenWithEncoding: ({ ctx }, key, encoding) =>
      ctx ? ctx.session.hub.reopenWithEncoding(key, encoding) : null,
    saveBuffer: ({ ctx }, key, options) =>
      ctx ? ctx.session.hub.saveBuffer(key, options) : { ok: false, buffer: null },
    syncWindowTabs: ({ ctx }, bufferKeys, options) => {
      if (!ctx) {
        return EMPTY_SHARED_BUFFER_SNAPSHOT
      }
      const releasePending = Boolean(
        options && typeof options === 'object' && options.releasePending
      )
      const nonBufferTabCount =
        options &&
        typeof options === 'object' &&
        typeof options.nonBufferTabCount === 'number' &&
        Number.isFinite(options.nonBufferTabCount)
          ? Math.max(0, Math.floor(options.nonBufferTabCount))
          : undefined
      if (ctx.windowId === undefined) {
        return ctx.session.hub.getSnapshot()
      }
      const bufferKeyList = Array.isArray(bufferKeys) ? bufferKeys : []
      const syncOptions: SyncWindowTabsOptions | undefined =
        releasePending || nonBufferTabCount !== undefined
          ? {
              ...(releasePending ? { releasePending: true } : {}),
              ...(nonBufferTabCount !== undefined ? { nonBufferTabCount } : {})
            }
          : undefined
      return ctx.session.syncWindowTabs
        ? ctx.session.syncWindowTabs(ctx.windowId, bufferKeyList, syncOptions)
        : ctx.session.hub.syncWindowTabs(ctx.windowId, bufferKeyList, syncOptions)
    },
    setAutoSavePaused: ({ ctx }, paused) => {
      if (ctx && ctx.windowId !== undefined) {
        ctx.session.hub.setAutoSavePaused(ctx.windowId, Boolean(paused))
      }
    },
    syncRenamedPath: ({ ctx }, oldPath, newPath) =>
      ctx ? ctx.session.hub.syncRenamedPath(oldPath, newPath) : [],
    syncDeletedPath: ({ ctx }, targetPath) => (ctx ? ctx.session.hub.syncDeletedPath(targetPath) : []),
    reconcileWorkspaceBuffersWithDisk: ({ ctx }, changeEvent) =>
      ctx
        ? ctx.session.hub.reconcileWorkspaceBuffersWithDisk(changeEvent)
        : { warnings: [], closedKeys: [] },
    prepareDiscardPaths: ({ ctx }, targetPaths) => {
      if (!ctx) return undefined
      return ctx.session.hub.prepareWorkspacePathsForDiscard(
        Array.isArray(targetPaths) ? targetPaths : []
      )
    },
    finishDiscardPaths: ({ ctx }, targetPaths, forceSync) =>
      ctx
        ? ctx.session.hub.finishWorkspacePathsDiscard(
            Array.isArray(targetPaths) ? targetPaths : [],
            Boolean(forceSync)
          )
        : [],
    clearWorkspaceBuffers: ({ ctx }) => (ctx ? ctx.session.hub.clearWorkspaceBuffers() : [])
  })

  return () => {
    unsubscribeSessions()
    unsubscribeConfig()
    unregisterHandlers()
  }
}
