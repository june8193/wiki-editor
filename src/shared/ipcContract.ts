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
  FocusOpenWorkspaceResult,
  OpenWorkspaceInNewWindowResult,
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

export type AppMenuCommand =
  | 'open-folder'
  | 'toggle-theme'
  | 'toggle-settings'
  | 'open-manual'
  | 'toggle-terminal'
  | 'new-terminal'

export type MainMenuAction =
  | 'quit'
  | 'copy-bug-report'
  | 'open-log-folder'
  | 'show-version'
  | 'check-for-updates'

export type DiagramExportFormat = 'png' | 'svg'

export interface DiagramSaveRequest {
  format: DiagramExportFormat
  suggestedName: string
  data: Uint8Array | string
}

export interface DiagramSaveResult {
  canceled: boolean
  filePath?: string
}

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
  -readonly [K in keyof TNamespace]: IpcMethodFromEndpoint<TNamespace[K]>
}

/**
 * Single declarative source of truth mapping all WikiApi IPC namespaces and methods
 * to their Electron channel names, request argument tuples, and response/event types.
 */
export const WIKI_IPC_CONTRACT = {
  config: {
    get: invoke<[], AppConfig>()('config:get'),
    update: invoke<[patch: Partial<AppConfig>], AppConfig>()('config:update'),
    getConfigPath: invoke<[], string>()('config:get-path'),
    readRaw: invoke<[], string>()('config:read-raw'),
    saveRaw: invoke<[raw: string], AppConfig>()('config:save-raw'),
    toggleFavoriteWorkspace: invoke<[workspacePath: string, name?: string], AppConfig>()(
      'config:toggle-favorite-workspace'
    ),
    removeFavoriteWorkspace: invoke<[workspacePath: string], AppConfig>()(
      'config:remove-favorite-workspace'
    ),
    onChanged: event<AppConfig>()('config:changed')
  },
  workspace: {
    selectFolder: invoke<[], string | null>()('workspace:select-folder'),
    open: invoke<[rootPath: string], WorkspaceInfo>()('workspace:open'),
    openInNewWindow: invoke<[rootPath: string], OpenWorkspaceInNewWindowResult>()(
      'workspace:open-in-new-window'
    ),
    focusIfOpen: invoke<[rootPath: string], FocusOpenWorkspaceResult>()('workspace:focus-if-open'),
    readDir: invoke<[dirPath?: string], WorkspaceEntry[]>()('workspace:read-dir'),
    listMarkdownFiles: invoke<[], WorkspaceEntry[]>()('workspace:list-markdown-files'),
    search: invoke<[request: WorkspaceSearchRequest], WorkspaceSearchResponse>()(
      'workspace:search'
    ),
    searchSymbols: invoke<[request: SymbolQueryRequest], SymbolCandidateMatch[]>()(
      'workspace:search-symbols'
    ),
    readFile: invoke<[filePath: string], string>()('workspace:read-file'),
    writeFile: invoke<[filePath: string, content: string], void>()('workspace:write-file'),
    createEntry: invoke<
      [parentDirPath: string, name: string, kind: WorkspaceEntryKind, initialContent?: string],
      WorkspaceEntry
    >()('workspace:create-entry'),
    renameEntry: invoke<[targetPath: string, newName: string], WorkspaceEntry>()(
      'workspace:rename-entry'
    ),
    moveEntries: invoke<[sourcePaths: string[], targetDirPath: string], WorkspaceMovedEntry[]>()(
      'workspace:move-entries'
    ),
    deleteEntry: invoke<[targetPath: string], void>()('workspace:delete-entry'),
    ingestImage: invoke<[input: WorkspaceImageIngestInput], WorkspaceImageIngestResult>()(
      'workspace:ingest-image'
    ),
    watch: invoke<[], void>()('workspace:watch'),
    unwatch: invoke<[], void>()('workspace:unwatch'),
    onChanged: event<WorkspaceChangeEvent>()('workspace:changed')
  },
  workspaceState: {
    get: invoke<[rootPath: string], PersistedWorkspaceState | null>()('workspace-state:get'),
    save: invoke<[rootPath: string, update: WorkspaceStateUpdate], PersistedWorkspaceState>()(
      'workspace-state:save'
    )
  },
  frontmatter: {
    getSchema: invoke<[], FrontmatterSchemaLoadResult>()('frontmatter:get-schema'),
    createDefaultSchema: invoke<[], FrontmatterSchemaLoadResult>()(
      'frontmatter:create-default-schema'
    ),
    saveSchema: invoke<[schema: WorkspaceFrontmatterSchema], FrontmatterSchemaLoadResult>()(
      'frontmatter:save-schema'
    ),
    getFieldValues: invoke<[fieldKeys?: string[]], WorkspaceFrontmatterFieldValuesResponse>()(
      'frontmatter:get-field-values'
    ),
    onSchemaChanged: event<FrontmatterSchemaLoadResult>()('frontmatter:schema-changed')
  },
  git: {
    status: invoke<[workspacePath: string], GitStatus>()('git:status'),
    init: invoke<[workspacePath: string], GitStatus>()('git:init'),
    stage: invoke<[workspacePath: string, paths: string[]], GitStatus>()('git:stage'),
    stageAll: invoke<[workspacePath: string], GitStatus>()('git:stage-all'),
    unstage: invoke<[workspacePath: string, paths: string[]], GitStatus>()('git:unstage'),
    unstageAll: invoke<[workspacePath: string], GitStatus>()('git:unstage-all'),
    discard: invoke<[workspacePath: string, paths: string[]], GitStatus>()('git:discard'),
    discardAll: invoke<[workspacePath: string], GitStatus>()('git:discard-all'),
    commit: invoke<[workspacePath: string, message: string], GitStatus>()('git:commit'),
    branches: invoke<[workspacePath: string], GitBranchList>()('git:branches'),
    checkout: invoke<[workspacePath: string, branchName: string], GitStatus>()('git:checkout'),
    pull: invoke<[workspacePath: string], GitStatus>()('git:pull'),
    push: invoke<[workspacePath: string], GitStatus>()('git:push'),
    fetch: invoke<[workspacePath: string], GitStatus>()('git:fetch'),
    autoFetch: invoke<[workspacePath: string], GitAutoFetchResult>()('git:auto-fetch'),
    sync: invoke<[workspacePath: string], GitSyncResult>()('git:sync'),
    log: invoke<[workspacePath: string, options?: GitLogOptions], GitLogResult>()('git:log'),
    commitDetail: invoke<[workspacePath: string, commitHash: string], GitCommitDetail>()(
      'git:commit-detail'
    ),
    diff: invoke<[workspacePath: string, request: GitDiffRequest], GitFileDiff>()('git:diff'),
    diffContents: invoke<[workspacePath: string, request: GitDiffRequest], GitDiffDocumentContents>()(
      'git:diff-contents'
    ),
    readBlobSnapshot: invoke<
      [workspacePath: string, request: GitBlobSnapshotRequest],
      GitBlobSnapshot
    >()('git:read-blob-snapshot'),
    compareRefs: invoke<[workspacePath: string], GitCompareRefList>()('git:compare-refs'),
    compareSummary: invoke<
      [workspacePath: string, request: GitCompareSummaryRequest],
      GitCompareSummary
    >()('git:compare-summary'),
    stashList: invoke<[workspacePath: string], GitStashEntry[]>()('git:stash-list'),
    stashDetail: invoke<[workspacePath: string, stashRef: string], GitStashDetail>()(
      'git:stash-detail'
    ),
    stashCreate: invoke<[workspacePath: string, options: GitStashCreateOptions], GitStatus>()(
      'git:stash-create'
    ),
    stashApply: invoke<[workspacePath: string, stashRef: string], GitStatus>()('git:stash-apply'),
    stashPop: invoke<[workspacePath: string, stashRef: string], GitStatus>()('git:stash-pop'),
    stashDrop: invoke<[workspacePath: string, stashRef: string], GitStashEntry[]>()(
      'git:stash-drop'
    ),
    stashClear: invoke<[workspacePath: string], GitStashEntry[]>()('git:stash-clear')
  },
  menu: {
    onCommand: event<AppMenuCommand>()('menu:command'),
    runAction: invoke<[action: MainMenuAction], void>()('menu:run-action')
  },
  buffer: {
    getSnapshot: invoke<[], SharedBufferStateSnapshot>()('buffer:get-snapshot'),
    openWorkspaceFile: invoke<
      [filePath: string, name?: string, initialContent?: string],
      DocumentBuffer
    >()('buffer:open-workspace-file'),
    openConfigDocument: invoke<[], DocumentBuffer>()('buffer:open-config-document'),
    refreshCleanConfig: invoke<[], DocumentBuffer | null>()('buffer:refresh-clean-config'),
    updateContent: invoke<[key: string, nextContent: string], DocumentBuffer | null>()(
      'buffer:update-content'
    ),
    setEncoding: invoke<[key: string, encoding: TextEncoding], DocumentBuffer | null>()(
      'buffer:set-encoding'
    ),
    reopenWithEncoding: invoke<[key: string, encoding: TextEncoding], DocumentBuffer | null>()(
      'buffer:reopen-with-encoding'
    ),
    saveBuffer: invoke<[key: string, options?: SaveBufferOptions], SaveBufferResult>()(
      'buffer:save-buffer'
    ),
    syncWindowTabs: invoke<
      [bufferKeys: string[], options?: SyncWindowTabsOptions],
      SharedBufferStateSnapshot
    >()('buffer:sync-window-tabs'),
    setAutoSavePaused: invoke<[paused: boolean], void>()('buffer:set-auto-save-paused'),
    syncRenamedPath: invoke<[oldPath: string, newPath: string], BufferKeyRemap[]>()(
      'buffer:sync-renamed-path'
    ),
    syncDeletedPath: invoke<[targetPath: string], string[]>()('buffer:sync-deleted-path'),
    reconcileWorkspaceBuffersWithDisk: invoke<
      [changeEvent?: WorkspaceChangeEvent],
      ReconcileBuffersResult
    >()('buffer:reconcile-workspace-buffers-with-disk'),
    prepareDiscardPaths: invoke<[targetPaths: readonly string[]], void>()(
      'buffer:prepare-discard-paths'
    ),
    finishDiscardPaths: invoke<[targetPaths: readonly string[], forceSync: boolean], string[]>()(
      'buffer:finish-discard-paths'
    ),
    clearWorkspaceBuffers: invoke<[], string[]>()('buffer:clear-workspace-buffers'),
    onEvent: event<SharedBufferHubEvent>()('buffer:event')
  },
  log: {
    write: invoke<[payload: RendererLogPayload], void>()('log:write')
  },
  clipboard: {
    writeText: invoke<[text: string], void>()('clipboard:write-text')
  },
  shell: {
    openExternalUrl: invoke<[url: string], boolean>()('shell:open-external-url')
  },
  diagram: {
    copyText: invoke<[text: string], void>()('diagram:copy-text'),
    copyImage: invoke<[pngBytes: Uint8Array], void>()('diagram:copy-image'),
    saveFile: invoke<[request: DiagramSaveRequest], DiagramSaveResult>()('diagram:save-file')
  },
  window: {
    getInitContext: invoke<[], WindowInitContext>()('window:get-init-context'),
    detachTabToNewWindow: invoke<[payload: TabTransferPayload], DetachTabToNewWindowResult>()(
      'window:detach-tab-to-new-window'
    ),
    startTabDrag: invoke<[input: TabDragStartInput], ActiveTabDragSession>()(
      'window:start-tab-drag'
    ),
    updateTabDragOutcome: invoke<
      [dragSessionId: string, outcome: TabDragResolution],
      ActiveTabDragSession | null
    >()('window:update-tab-drag-outcome'),
    acceptTabDragDrop: invoke<[input?: AcceptTabDragDropInput], AcceptTabDragDropResult>()(
      'window:accept-tab-drag-drop'
    ),
    endTabDrag: invoke<[input: TabDragEndInput], TabDragEndResult>()('window:end-tab-drag'),
    onTabDragStateChanged: event<ActiveTabDragSession | null>()('window:drag-state-changed'),
    closeCurrent: invoke<[], void>()('window:close-current'),
    onCloseRequested: voidEvent()('window:close-requested'),
    resolveCloseRequest: invoke<[approved: boolean], void>()('window:resolve-close-request'),
    setCloseFlushEnabled: invoke<[enabled: boolean], void>()('window:set-close-flush-enabled')
  },
  terminal: {
    listProfiles: invoke<[], TerminalShellProfile[]>()('terminal:list-profiles'),
    createSession: invoke<[request: TerminalCreateRequest], TerminalSessionInfo>()(
      'terminal:create-session'
    ),
    write: invoke<[sessionId: string, data: string], void>()('terminal:write'),
    resize: invoke<[sessionId: string, cols: number, rows: number], void>()('terminal:resize'),
    closeSession: invoke<[sessionId: string], void>()('terminal:close-session'),
    openExternalUrl: invoke<[url: string], boolean>()('terminal:open-external-url'),
    onData: event<TerminalDataEvent>()('terminal:data'),
    onExit: event<TerminalExitEvent>()('terminal:exit')
  },
  update: {
    checkForUpdates: invoke<[], AppUpdateStatus>()('update:check-for-updates'),
    getStatus: invoke<[], AppUpdateStatus>()('update:get-status'),
    quitAndInstall: invoke<[], boolean>()('update:quit-and-install'),
    onStatusChanged: event<AppUpdateStatus>()('update:status-changed')
  }
} as const

export type WikiIpcContract = typeof WIKI_IPC_CONTRACT

export type WikiConfigApi = IpcNamespaceApi<WikiIpcContract['config']>
export type WikiWorkspaceApi = IpcNamespaceApi<WikiIpcContract['workspace']> & {
  getPathForFile(file: File): string
}
export type WikiWorkspaceStateApi = IpcNamespaceApi<WikiIpcContract['workspaceState']>
export type WikiFrontmatterApi = IpcNamespaceApi<WikiIpcContract['frontmatter']>
export type WikiGitApi = IpcNamespaceApi<WikiIpcContract['git']>
export type WikiMenuApi = IpcNamespaceApi<WikiIpcContract['menu']>
export type WikiBufferApi = IpcNamespaceApi<WikiIpcContract['buffer']>
export type WikiLogApi = IpcNamespaceApi<WikiIpcContract['log']>
export type WikiClipboardApi = IpcNamespaceApi<WikiIpcContract['clipboard']>
export type WikiShellApi = IpcNamespaceApi<WikiIpcContract['shell']>
export type WikiDiagramApi = IpcNamespaceApi<WikiIpcContract['diagram']>
export type WikiWindowApi = { readonly role: WindowRole } & IpcNamespaceApi<
  WikiIpcContract['window']
>
export type WikiTerminalApi = IpcNamespaceApi<WikiIpcContract['terminal']>
export type WikiUpdateApi = IpcNamespaceApi<WikiIpcContract['update']>

export type WikiApi = {
  [K in keyof WikiIpcContract]: K extends 'workspace'
    ? WikiWorkspaceApi
    : K extends 'window'
      ? WikiWindowApi
      : IpcNamespaceApi<WikiIpcContract[K]>
}

/**
 * Helper type exclusively for unit tests that stub only a subset of WikiApi namespaces/methods.
 */
export type WikiApiPartialStub = {
  [K in keyof WikiApi]?: Partial<WikiApi[K]>
}
