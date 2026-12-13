import type {
  WorkspaceImageIngestInput,
  WorkspaceImageIngestResult
} from './assets'
import type { AppConfig } from './config'
import type {
  BufferKeyRemap,
  DocumentBuffer,
  ReconcileBuffersResult,
  SaveBufferOptions,
  SaveBufferResult,
  SharedBufferHubEvent,
  SharedBufferStateSnapshot,
  SyncWindowTabsOptions
} from './documentBuffer'
import type { TextEncoding } from './encoding'
import type {
  FrontmatterSchemaLoadResult,
  WorkspaceFrontmatterFieldValuesResponse,
  WorkspaceFrontmatterSchema
} from './frontmatter'
import type {
  GitAutoFetchResult,
  GitBranchList,
  GitCommitDetail,
  GitCompareRefList,
  GitCompareSummary,
  GitCompareSummaryRequest,
  GitDiffDocumentContents,
  GitDiffRequest,
  GitFileDiff,
  GitLogOptions,
  GitLogResult,
  GitStashCreateOptions,
  GitStashDetail,
  GitStashEntry,
  GitStatus,
  GitSyncResult
} from './git'
import {
  type AppMenuCommand,
  BUFFER_IPC_CHANNELS,
  CLIPBOARD_IPC_CHANNELS,
  CONFIG_IPC_CHANNELS,
  DIAGRAM_IPC_CHANNELS,
  type DiagramSaveRequest,
  type DiagramSaveResult,
  FRONTMATTER_IPC_CHANNELS,
  type FocusOpenWorkspaceResult,
  GIT_IPC_CHANNELS,
  LOG_IPC_CHANNELS,
  type MainMenuAction,
  MENU_IPC_CHANNELS,
  type OpenWorkspaceInNewWindowResult,
  SHELL_IPC_CHANNELS,
  TERMINAL_IPC_CHANNELS,
  UPDATE_IPC_CHANNELS,
  type WikiApi,
  WINDOW_IPC_CHANNELS,
  WORKSPACE_IPC_CHANNELS,
  WORKSPACE_STATE_IPC_CHANNELS
} from './ipc'
import type { RendererLogPayload } from './logging'
import type { WorkspaceSearchRequest, WorkspaceSearchResponse } from './search'
import type {
  GitBlobSnapshot,
  GitBlobSnapshotRequest,
  SymbolCandidateMatch,
  SymbolQueryRequest
} from './symbol'
import type {
  TerminalCreateRequest,
  TerminalDataEvent,
  TerminalExitEvent,
  TerminalSessionInfo,
  TerminalShellProfile
} from './terminal'
import type { AppUpdateStatus } from './update'
import type {
  AcceptTabDragDropInput,
  AcceptTabDragDropResult,
  ActiveTabDragSession,
  DetachTabToNewWindowResult,
  TabDragEndInput,
  TabDragEndResult,
  TabDragResolution,
  TabDragStartInput,
  TabTransferPayload,
  WindowInitContext,
  WindowRole
} from './window'
import type {
  WorkspaceChangeEvent,
  WorkspaceEntry,
  WorkspaceEntryKind,
  WorkspaceInfo,
  WorkspaceMovedEntry
} from './workspace'
import type {
  PersistedWorkspaceState,
  WorkspaceStateUpdate
} from './workspaceState'

export interface IpcInvokeEndpoint<
  TChannel extends string = string,
  TArgs extends readonly unknown[] = readonly unknown[],
  TResult = unknown
> {
  readonly kind: 'invoke'
  readonly channel: TChannel
  /** Phantom type carrier for request arguments. */
  readonly _args?: TArgs
  /** Phantom type carrier for response payload. */
  readonly _result?: TResult
}

export interface IpcEventEndpoint<
  TChannel extends string = string,
  TPayload = unknown
> {
  readonly kind: 'event'
  readonly channel: TChannel
  readonly hasPayload: boolean
  /** Phantom type carrier for event payload. */
  readonly _payload?: TPayload
}

export type IpcEndpoint = IpcInvokeEndpoint | IpcEventEndpoint

function invoke<TArgs extends readonly unknown[], TResult>() {
  return <const TChannel extends string>(
    channel: TChannel
  ): IpcInvokeEndpoint<TChannel, TArgs, TResult> => ({
    kind: 'invoke',
    channel
  })
}

function event<TPayload>() {
  return <const TChannel extends string>(
    channel: TChannel
  ): IpcEventEndpoint<TChannel, TPayload> => ({
    kind: 'event',
    channel,
    hasPayload: true
  })
}

function voidEvent() {
  return <const TChannel extends string>(channel: TChannel): IpcEventEndpoint<TChannel, void> => ({
    kind: 'event',
    channel,
    hasPayload: false
  })
}

export type IpcMethodFromEndpoint<TEndpoint> =
  TEndpoint extends IpcInvokeEndpoint<string, infer TArgs, infer TResult>
    ? (...args: TArgs) => Promise<TResult>
    : TEndpoint extends IpcEventEndpoint<string, infer TPayload>
      ? [TPayload] extends [void]
        ? (listener: () => void) => () => void
        : (listener: (payload: TPayload) => void) => () => void
      : never

export type IpcNamespaceApi<TNamespace extends Record<string, IpcEndpoint>> = {
  [K in keyof TNamespace]: IpcMethodFromEndpoint<TNamespace[K]>
}

/**
 * Single declarative source of truth mapping all WikiApi IPC namespaces and methods
 * to their Electron channel names, request argument tuples, and response/event types.
 */
export const WIKI_IPC_CONTRACT = {
  config: {
    get: invoke<[], AppConfig>()(CONFIG_IPC_CHANNELS.get),
    update: invoke<[patch: Partial<AppConfig>], AppConfig>()(CONFIG_IPC_CHANNELS.update),
    getConfigPath: invoke<[], string>()(CONFIG_IPC_CHANNELS.getPath),
    readRaw: invoke<[], string>()(CONFIG_IPC_CHANNELS.readRaw),
    saveRaw: invoke<[raw: string], AppConfig>()(CONFIG_IPC_CHANNELS.saveRaw),
    toggleFavoriteWorkspace: invoke<[workspacePath: string, name?: string], AppConfig>()(
      CONFIG_IPC_CHANNELS.toggleFavoriteWorkspace
    ),
    removeFavoriteWorkspace: invoke<[workspacePath: string], AppConfig>()(
      CONFIG_IPC_CHANNELS.removeFavoriteWorkspace
    ),
    onChanged: event<AppConfig>()(CONFIG_IPC_CHANNELS.changed)
  },
  workspace: {
    selectFolder: invoke<[], string | null>()(WORKSPACE_IPC_CHANNELS.selectFolder),
    open: invoke<[rootPath: string], WorkspaceInfo>()(WORKSPACE_IPC_CHANNELS.open),
    openInNewWindow: invoke<[rootPath: string], OpenWorkspaceInNewWindowResult>()(
      WORKSPACE_IPC_CHANNELS.openInNewWindow
    ),
    focusIfOpen: invoke<[rootPath: string], FocusOpenWorkspaceResult>()(
      WORKSPACE_IPC_CHANNELS.focusIfOpen
    ),
    readDir: invoke<[dirPath?: string], WorkspaceEntry[]>()(WORKSPACE_IPC_CHANNELS.readDir),
    listMarkdownFiles: invoke<[], WorkspaceEntry[]>()(WORKSPACE_IPC_CHANNELS.listMarkdownFiles),
    search: invoke<[request: WorkspaceSearchRequest], WorkspaceSearchResponse>()(
      WORKSPACE_IPC_CHANNELS.search
    ),
    searchSymbols: invoke<[request: SymbolQueryRequest], SymbolCandidateMatch[]>()(
      WORKSPACE_IPC_CHANNELS.searchSymbols
    ),
    readFile: invoke<[filePath: string], string>()(WORKSPACE_IPC_CHANNELS.readFile),
    writeFile: invoke<[filePath: string, content: string], void>()(
      WORKSPACE_IPC_CHANNELS.writeFile
    ),
    createEntry: invoke<
      [parentDirPath: string, name: string, kind: WorkspaceEntryKind, initialContent?: string],
      WorkspaceEntry
    >()(WORKSPACE_IPC_CHANNELS.createEntry),
    renameEntry: invoke<[targetPath: string, newName: string], WorkspaceEntry>()(
      WORKSPACE_IPC_CHANNELS.renameEntry
    ),
    moveEntries: invoke<[sourcePaths: string[], targetDirPath: string], WorkspaceMovedEntry[]>()(
      WORKSPACE_IPC_CHANNELS.moveEntries
    ),
    deleteEntry: invoke<[targetPath: string], void>()(WORKSPACE_IPC_CHANNELS.deleteEntry),
    ingestImage: invoke<[input: WorkspaceImageIngestInput], WorkspaceImageIngestResult>()(
      WORKSPACE_IPC_CHANNELS.ingestImage
    ),
    watch: invoke<[], void>()(WORKSPACE_IPC_CHANNELS.watch),
    unwatch: invoke<[], void>()(WORKSPACE_IPC_CHANNELS.unwatch),
    onChanged: event<WorkspaceChangeEvent>()(WORKSPACE_IPC_CHANNELS.changed)
  },
  workspaceState: {
    get: invoke<[rootPath: string], PersistedWorkspaceState | null>()(
      WORKSPACE_STATE_IPC_CHANNELS.get
    ),
    save: invoke<[rootPath: string, update: WorkspaceStateUpdate], PersistedWorkspaceState>()(
      WORKSPACE_STATE_IPC_CHANNELS.save
    )
  },
  frontmatter: {
    getSchema: invoke<[], FrontmatterSchemaLoadResult>()(FRONTMATTER_IPC_CHANNELS.getSchema),
    createDefaultSchema: invoke<[], FrontmatterSchemaLoadResult>()(
      FRONTMATTER_IPC_CHANNELS.createDefaultSchema
    ),
    saveSchema: invoke<[schema: WorkspaceFrontmatterSchema], FrontmatterSchemaLoadResult>()(
      FRONTMATTER_IPC_CHANNELS.saveSchema
    ),
    getFieldValues: invoke<[fieldKeys?: string[]], WorkspaceFrontmatterFieldValuesResponse>()(
      FRONTMATTER_IPC_CHANNELS.getFieldValues
    ),
    onSchemaChanged: event<FrontmatterSchemaLoadResult>()(FRONTMATTER_IPC_CHANNELS.schemaChanged)
  },
  git: {
    status: invoke<[workspacePath: string], GitStatus>()(GIT_IPC_CHANNELS.status),
    init: invoke<[workspacePath: string], GitStatus>()(GIT_IPC_CHANNELS.init),
    stage: invoke<[workspacePath: string, paths: string[]], GitStatus>()(GIT_IPC_CHANNELS.stage),
    stageAll: invoke<[workspacePath: string], GitStatus>()(GIT_IPC_CHANNELS.stageAll),
    unstage: invoke<[workspacePath: string, paths: string[]], GitStatus>()(
      GIT_IPC_CHANNELS.unstage
    ),
    unstageAll: invoke<[workspacePath: string], GitStatus>()(GIT_IPC_CHANNELS.unstageAll),
    discard: invoke<[workspacePath: string, paths: string[]], GitStatus>()(
      GIT_IPC_CHANNELS.discard
    ),
    discardAll: invoke<[workspacePath: string], GitStatus>()(GIT_IPC_CHANNELS.discardAll),
    commit: invoke<[workspacePath: string, message: string], GitStatus>()(GIT_IPC_CHANNELS.commit),
    branches: invoke<[workspacePath: string], GitBranchList>()(GIT_IPC_CHANNELS.branches),
    checkout: invoke<[workspacePath: string, branchName: string], GitStatus>()(
      GIT_IPC_CHANNELS.checkout
    ),
    pull: invoke<[workspacePath: string], GitStatus>()(GIT_IPC_CHANNELS.pull),
    push: invoke<[workspacePath: string], GitStatus>()(GIT_IPC_CHANNELS.push),
    fetch: invoke<[workspacePath: string], GitStatus>()(GIT_IPC_CHANNELS.fetch),
    autoFetch: invoke<[workspacePath: string], GitAutoFetchResult>()(GIT_IPC_CHANNELS.autoFetch),
    sync: invoke<[workspacePath: string], GitSyncResult>()(GIT_IPC_CHANNELS.sync),
    log: invoke<[workspacePath: string, options?: GitLogOptions], GitLogResult>()(
      GIT_IPC_CHANNELS.log
    ),
    commitDetail: invoke<[workspacePath: string, commitHash: string], GitCommitDetail>()(
      GIT_IPC_CHANNELS.commitDetail
    ),
    diff: invoke<[workspacePath: string, request: GitDiffRequest], GitFileDiff>()(
      GIT_IPC_CHANNELS.diff
    ),
    diffContents: invoke<[workspacePath: string, request: GitDiffRequest], GitDiffDocumentContents>()(
      GIT_IPC_CHANNELS.diffContents
    ),
    readBlobSnapshot: invoke<[workspacePath: string, request: GitBlobSnapshotRequest], GitBlobSnapshot>()(
      GIT_IPC_CHANNELS.readBlobSnapshot
    ),
    compareRefs: invoke<[workspacePath: string], GitCompareRefList>()(GIT_IPC_CHANNELS.compareRefs),
    compareSummary: invoke<[workspacePath: string, request: GitCompareSummaryRequest], GitCompareSummary>()(
      GIT_IPC_CHANNELS.compareSummary
    ),
    stashList: invoke<[workspacePath: string], GitStashEntry[]>()(GIT_IPC_CHANNELS.stashList),
    stashDetail: invoke<[workspacePath: string, stashRef: string], GitStashDetail>()(
      GIT_IPC_CHANNELS.stashDetail
    ),
    stashCreate: invoke<[workspacePath: string, options: GitStashCreateOptions], GitStatus>()(
      GIT_IPC_CHANNELS.stashCreate
    ),
    stashApply: invoke<[workspacePath: string, stashRef: string], GitStatus>()(
      GIT_IPC_CHANNELS.stashApply
    ),
    stashPop: invoke<[workspacePath: string, stashRef: string], GitStatus>()(
      GIT_IPC_CHANNELS.stashPop
    ),
    stashDrop: invoke<[workspacePath: string, stashRef: string], GitStashEntry[]>()(
      GIT_IPC_CHANNELS.stashDrop
    ),
    stashClear: invoke<[workspacePath: string], GitStashEntry[]>()(GIT_IPC_CHANNELS.stashClear)
  },
  menu: {
    onCommand: event<AppMenuCommand>()(MENU_IPC_CHANNELS.command),
    runAction: invoke<[action: MainMenuAction], void>()(MENU_IPC_CHANNELS.runAction)
  },
  buffer: {
    getSnapshot: invoke<[], SharedBufferStateSnapshot>()(BUFFER_IPC_CHANNELS.getSnapshot),
    openWorkspaceFile: invoke<
      [filePath: string, name?: string, initialContent?: string],
      DocumentBuffer
    >()(BUFFER_IPC_CHANNELS.openWorkspaceFile),
    openConfigDocument: invoke<[], DocumentBuffer>()(BUFFER_IPC_CHANNELS.openConfigDocument),
    refreshCleanConfig: invoke<[], DocumentBuffer | null>()(
      BUFFER_IPC_CHANNELS.refreshCleanConfig
    ),
    updateContent: invoke<[key: string, nextContent: string], DocumentBuffer | null>()(
      BUFFER_IPC_CHANNELS.updateContent
    ),
    setEncoding: invoke<[key: string, encoding: TextEncoding], DocumentBuffer | null>()(
      BUFFER_IPC_CHANNELS.setEncoding
    ),
    reopenWithEncoding: invoke<[key: string, encoding: TextEncoding], DocumentBuffer | null>()(
      BUFFER_IPC_CHANNELS.reopenWithEncoding
    ),
    saveBuffer: invoke<[key: string, options?: SaveBufferOptions], SaveBufferResult>()(
      BUFFER_IPC_CHANNELS.saveBuffer
    ),
    syncWindowTabs: invoke<
      [bufferKeys: string[], options?: SyncWindowTabsOptions],
      SharedBufferStateSnapshot
    >()(BUFFER_IPC_CHANNELS.syncWindowTabs),
    setAutoSavePaused: invoke<[paused: boolean], void>()(BUFFER_IPC_CHANNELS.setAutoSavePaused),
    syncRenamedPath: invoke<[oldPath: string, newPath: string], BufferKeyRemap[]>()(
      BUFFER_IPC_CHANNELS.syncRenamedPath
    ),
    syncDeletedPath: invoke<[targetPath: string], string[]>()(
      BUFFER_IPC_CHANNELS.syncDeletedPath
    ),
    reconcileWorkspaceBuffersWithDisk: invoke<
      [changeEvent?: WorkspaceChangeEvent],
      ReconcileBuffersResult
    >()(BUFFER_IPC_CHANNELS.reconcileWorkspaceBuffersWithDisk),
    prepareDiscardPaths: invoke<[targetPaths: readonly string[]], void>()(
      BUFFER_IPC_CHANNELS.prepareDiscardPaths
    ),
    finishDiscardPaths: invoke<[targetPaths: readonly string[], forceSync: boolean], string[]>()(
      BUFFER_IPC_CHANNELS.finishDiscardPaths
    ),
    clearWorkspaceBuffers: invoke<[], string[]>()(BUFFER_IPC_CHANNELS.clearWorkspaceBuffers),
    onEvent: event<SharedBufferHubEvent>()(BUFFER_IPC_CHANNELS.event)
  },
  log: {
    write: invoke<[payload: RendererLogPayload], void>()(LOG_IPC_CHANNELS.write)
  },
  clipboard: {
    writeText: invoke<[text: string], void>()(CLIPBOARD_IPC_CHANNELS.writeText)
  },
  shell: {
    openExternalUrl: invoke<[url: string], boolean>()(SHELL_IPC_CHANNELS.openExternalUrl)
  },
  diagram: {
    copyText: invoke<[text: string], void>()(DIAGRAM_IPC_CHANNELS.copyText),
    copyImage: invoke<[pngBytes: Uint8Array], void>()(DIAGRAM_IPC_CHANNELS.copyImage),
    saveFile: invoke<[request: DiagramSaveRequest], DiagramSaveResult>()(
      DIAGRAM_IPC_CHANNELS.saveFile
    )
  },
  window: {
    getInitContext: invoke<[], WindowInitContext>()(WINDOW_IPC_CHANNELS.getInitContext),
    detachTabToNewWindow: invoke<[payload: TabTransferPayload], DetachTabToNewWindowResult>()(
      WINDOW_IPC_CHANNELS.detachTabToNewWindow
    ),
    startTabDrag: invoke<[input: TabDragStartInput], ActiveTabDragSession>()(
      WINDOW_IPC_CHANNELS.startTabDrag
    ),
    updateTabDragOutcome: invoke<
      [dragSessionId: string, outcome: TabDragResolution],
      ActiveTabDragSession | null
    >()(WINDOW_IPC_CHANNELS.updateTabDragOutcome),
    acceptTabDragDrop: invoke<[input?: AcceptTabDragDropInput], AcceptTabDragDropResult>()(
      WINDOW_IPC_CHANNELS.acceptTabDragDrop
    ),
    endTabDrag: invoke<[input: TabDragEndInput], TabDragEndResult>()(
      WINDOW_IPC_CHANNELS.endTabDrag
    ),
    onTabDragStateChanged: event<ActiveTabDragSession | null>()(
      WINDOW_IPC_CHANNELS.dragStateChanged
    ),
    closeCurrent: invoke<[], void>()(WINDOW_IPC_CHANNELS.closeCurrent),
    onCloseRequested: voidEvent()(WINDOW_IPC_CHANNELS.closeRequested),
    resolveCloseRequest: invoke<[approved: boolean], void>()(
      WINDOW_IPC_CHANNELS.resolveCloseRequest
    ),
    setCloseFlushEnabled: invoke<[enabled: boolean], void>()(
      WINDOW_IPC_CHANNELS.setCloseFlushEnabled
    )
  },
  terminal: {
    listProfiles: invoke<[], TerminalShellProfile[]>()(TERMINAL_IPC_CHANNELS.listProfiles),
    createSession: invoke<[request: TerminalCreateRequest], TerminalSessionInfo>()(
      TERMINAL_IPC_CHANNELS.createSession
    ),
    write: invoke<[sessionId: string, data: string], void>()(TERMINAL_IPC_CHANNELS.write),
    resize: invoke<[sessionId: string, cols: number, rows: number], void>()(
      TERMINAL_IPC_CHANNELS.resize
    ),
    closeSession: invoke<[sessionId: string], void>()(TERMINAL_IPC_CHANNELS.closeSession),
    openExternalUrl: invoke<[url: string], boolean>()(TERMINAL_IPC_CHANNELS.openExternalUrl),
    onData: event<TerminalDataEvent>()(TERMINAL_IPC_CHANNELS.data),
    onExit: event<TerminalExitEvent>()(TERMINAL_IPC_CHANNELS.exit)
  },
  update: {
    checkForUpdates: invoke<[], AppUpdateStatus>()(UPDATE_IPC_CHANNELS.checkForUpdates),
    getStatus: invoke<[], AppUpdateStatus>()(UPDATE_IPC_CHANNELS.getStatus),
    quitAndInstall: invoke<[], boolean>()(UPDATE_IPC_CHANNELS.quitAndInstall),
    onStatusChanged: event<AppUpdateStatus>()(UPDATE_IPC_CHANNELS.statusChanged)
  }
} as const

export type WikiIpcContract = typeof WIKI_IPC_CONTRACT

export type WikiContractApi = {
  [K in keyof WikiIpcContract]: K extends 'workspace'
    ? IpcNamespaceApi<WikiIpcContract[K]> & { getPathForFile(file: File): string }
    : K extends 'window'
      ? { role: WindowRole } & IpcNamespaceApi<WikiIpcContract[K]>
      : IpcNamespaceApi<WikiIpcContract[K]>
}

/**
 * Compile-time contract adapter verifying that an API implementation satisfies both
 * the declarative WIKI_IPC_CONTRACT and Required<WikiApi>.
 */
export function adaptWikiContractApi<T extends WikiContractApi & Required<WikiApi>>(api: T): T {
  return api
}
