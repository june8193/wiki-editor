import { WORKSPACE_IPC_CHANNELS } from '@shared/ipc'
import { WIKI_IPC_CONTRACT } from '@shared/ipcContract'
import type {
  FocusOpenWorkspaceResult,
  OpenWorkspaceInNewWindowResult,
  WorkspaceInfo
} from '@shared/workspace'
import type { WorkspaceQueryAndSchemaHub } from '@shared/workspaceQueryAndSchema'
import { ConfigService } from '../config/ConfigService'
import type { LogService } from '../logging/LogService'
import { WorkspaceFsService } from '../workspace/WorkspaceFsService'
import { createIpcDispatcher, requireMainSession, requireSession } from './ipcDispatcher'
import { broadcastIpcEvent, type IpcMainLike, type WebContentsLike } from './ipcHelpers'

export interface WorkspaceIpcSession {
  workspaceService: WorkspaceFsService
  queryAndSchemaHub: WorkspaceQueryAndSchemaHub
  getTargets: () => WebContentsLike[]
  isMainWindow: (sender: WebContentsLike | undefined) => boolean
}

export interface WorkspaceIpcCoordinator {
  resolveSession: (sender: WebContentsLike | undefined) => WorkspaceIpcSession | undefined
  openWorkspaceInSession: (
    sender: WebContentsLike | undefined,
    rootPath: string
  ) => Promise<WorkspaceInfo>
  openWorkspaceInNewWindow?: (
    sender: WebContentsLike | undefined,
    rootPath: string
  ) => Promise<OpenWorkspaceInNewWindowResult>
  focusWorkspaceIfOpen?: (
    sender: WebContentsLike | undefined,
    rootPath: string
  ) => Promise<FocusOpenWorkspaceResult>
  onSessionDisposed?: (listener: (session: WorkspaceIpcSession) => void) => () => void
}

export interface RegisterWorkspaceIpcOptions {
  ipcMain: IpcMainLike
  configService: ConfigService
  selectDirectory: (sender?: WebContentsLike) => Promise<string | null>
  coordinator: WorkspaceIpcCoordinator
  logService?: LogService
}

/**
 * Registers workspace:* IPC handlers and broadcasts filesystem watch updates to each session's live renderers.
 */
export function registerWorkspaceIpc({
  ipcMain,
  configService,
  selectDirectory,
  coordinator,
  logService
}: RegisterWorkspaceIpcOptions): () => void {
  const watchersByService = new Map<WorkspaceFsService, () => void>()

  const clearWatcher = (targetService: WorkspaceFsService): void => {
    watchersByService.get(targetService)?.()
    watchersByService.delete(targetService)
    targetService.unwatch()
  }

  const clearAllWatchers = (): void => {
    for (const service of Array.from(watchersByService.keys())) {
      clearWatcher(service)
    }
  }

  const unsubscribeSessionDisposed = coordinator.onSessionDisposed?.((session) => {
    clearWatcher(session.workspaceService)
  })

  const dispatch = createIpcDispatcher(ipcMain, {
    resolveContext: (sender) => {
      const resolveMainSession = (): WorkspaceIpcSession | undefined => {
        const session = coordinator.resolveSession(sender)
        return session && session.isMainWindow(sender) ? session : undefined
      }
      return {
        sender,
        requireSession: () =>
          requireSession(sender, (target) => coordinator.resolveSession(target)),
        resolveMainSession,
        requireMainSession: () =>
          requireMainSession(
            sender,
            (target) => coordinator.resolveSession(target),
            'Only the main window can open a workspace'
          )
      }
    },
    logService
  })

  const removeHandlers = dispatch(WIKI_IPC_CONTRACT.workspace, {
    selectFolder: ({ sender }) => selectDirectory(sender),
    open: async ({ sender, requireMainSession }, rootPath) => {
      const session = requireMainSession()
      const info = await coordinator.openWorkspaceInSession(sender, rootPath)
      watchersByService.delete(session.workspaceService)
      await configService.recordRecentWorkspace(info.rootPath)
      return info
    },
    openInNewWindow: ({ sender, requireMainSession }, rootPath) => {
      requireMainSession()
      if (!coordinator.openWorkspaceInNewWindow) {
        throw new Error('Multi-window workspace opening is not configured')
      }
      return coordinator.openWorkspaceInNewWindow(sender, rootPath)
    },
    focusIfOpen: ({ sender, requireMainSession }, rootPath) => {
      requireMainSession()
      return coordinator.focusWorkspaceIfOpen
        ? coordinator.focusWorkspaceIfOpen(sender, rootPath)
        : { focused: false }
    },
    readDir: ({ requireSession: getSession }, dirPath) =>
      getSession().workspaceService.readDir(dirPath),
    listMarkdownFiles: ({ requireSession: getSession }) =>
      getSession().workspaceService.listMarkdownFiles(),
    search: ({ requireSession: getSession }, request) =>
      getSession().queryAndSchemaHub.search(request),
    searchSymbols: ({ requireSession: getSession }, request) =>
      getSession().queryAndSchemaHub.searchSymbols(request),
    readFile: ({ requireSession: getSession }, filePath) =>
      getSession().workspaceService.readFile(filePath),
    writeFile: ({ requireSession: getSession }, filePath, content) =>
      getSession().workspaceService.writeFile(filePath, content),
    createEntry: ({ requireSession: getSession }, parentDirPath, name, kind, initialContent) =>
      getSession().workspaceService.createEntry(parentDirPath, name, kind, initialContent),
    renameEntry: ({ requireSession: getSession }, targetPath, newName) =>
      getSession().workspaceService.renameEntry(targetPath, newName),
    moveEntries: ({ requireSession: getSession }, sourcePaths, targetDirPath) =>
      getSession().workspaceService.moveEntries(sourcePaths, targetDirPath),
    deleteEntry: ({ requireSession: getSession }, targetPath) =>
      getSession().workspaceService.deleteEntry(targetPath),
    ingestImage: ({ requireSession: getSession }, input) =>
      getSession().workspaceService.ingestImage(input),
    watch: ({ resolveMainSession }) => {
      const session = resolveMainSession()
      if (!session) {
        return
      }
      if (!watchersByService.has(session.workspaceService)) {
        const stop = session.workspaceService.watch((changeEvent) => {
          broadcastIpcEvent(session.getTargets, WORKSPACE_IPC_CHANNELS.changed, changeEvent)
        })
        watchersByService.set(session.workspaceService, stop)
      }
    },
    unwatch: ({ resolveMainSession }) => {
      const session = resolveMainSession()
      if (!session) {
        return
      }
      clearWatcher(session.workspaceService)
    }
  })

  return () => {
    unsubscribeSessionDisposed?.()
    clearAllWatchers()
    removeHandlers()
  }
}
