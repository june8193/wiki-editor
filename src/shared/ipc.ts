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
import type { RendererLogPayload } from './logging'
import type { WorkspaceSearchRequest, WorkspaceSearchResponse } from './search'
import type {
  GitBlobSnapshot,
  GitBlobSnapshotRequest,
  SymbolCandidateMatch,
  SymbolQueryRequest
} from './symbol'
import type {
  FocusOpenWorkspaceResult,
  OpenWorkspaceInNewWindowResult,
  WorkspaceChangeEvent,
  WorkspaceEntry,
  WorkspaceEntryKind,
  WorkspaceInfo,
  WorkspaceMovedEntry
} from './workspace'
export type { FocusOpenWorkspaceResult, OpenWorkspaceInNewWindowResult } from './workspace'
import type {
  PersistedWorkspaceState,
  WorkspaceStateUpdate
} from './workspaceState'
import type {
  TerminalCreateRequest,
  TerminalDataEvent,
  TerminalExitEvent,
  TerminalSessionInfo,
  TerminalShellProfile
} from './terminal'
import type { AppUpdateStatus } from './update'

export const CONFIG_IPC_CHANNELS = {
  get: 'config:get',
  update: 'config:update',
  getPath: 'config:get-path',
  readRaw: 'config:read-raw',
  saveRaw: 'config:save-raw',
  toggleFavoriteWorkspace: 'config:toggle-favorite-workspace',
  removeFavoriteWorkspace: 'config:remove-favorite-workspace',
  changed: 'config:changed'
} as const

export const WORKSPACE_IPC_CHANNELS = {
  selectFolder: 'workspace:select-folder',
  open: 'workspace:open',
  openInNewWindow: 'workspace:open-in-new-window',
  focusIfOpen: 'workspace:focus-if-open',
  readDir: 'workspace:read-dir',
  listMarkdownFiles: 'workspace:list-markdown-files',
  search: 'workspace:search',
  searchSymbols: 'workspace:search-symbols',
  readFile: 'workspace:read-file',
  writeFile: 'workspace:write-file',
  createEntry: 'workspace:create-entry',
  renameEntry: 'workspace:rename-entry',
  moveEntries: 'workspace:move-entries',
  deleteEntry: 'workspace:delete-entry',
  ingestImage: 'workspace:ingest-image',
  watch: 'workspace:watch',
  unwatch: 'workspace:unwatch',
  changed: 'workspace:changed'
} as const

export const WORKSPACE_STATE_IPC_CHANNELS = {
  get: 'workspace-state:get',
  save: 'workspace-state:save'
} as const

export const FRONTMATTER_IPC_CHANNELS = {
  getSchema: 'frontmatter:get-schema',
  createDefaultSchema: 'frontmatter:create-default-schema',
  saveSchema: 'frontmatter:save-schema',
  getFieldValues: 'frontmatter:get-field-values',
  schemaChanged: 'frontmatter:schema-changed'
} as const

export const GIT_IPC_CHANNELS = {
  status: 'git:status',
  init: 'git:init',
  stage: 'git:stage',
  stageAll: 'git:stage-all',
  unstage: 'git:unstage',
  unstageAll: 'git:unstage-all',
  discard: 'git:discard',
  discardAll: 'git:discard-all',
  commit: 'git:commit',
  branches: 'git:branches',
  checkout: 'git:checkout',
  pull: 'git:pull',
  push: 'git:push',
  fetch: 'git:fetch',
  autoFetch: 'git:auto-fetch',
  sync: 'git:sync',
  log: 'git:log',
  commitDetail: 'git:commit-detail',
  diff: 'git:diff',
  diffContents: 'git:diff-contents',
  readBlobSnapshot: 'git:read-blob-snapshot',
  compareRefs: 'git:compare-refs',
  compareSummary: 'git:compare-summary',
  stashList: 'git:stash-list',
  stashDetail: 'git:stash-detail',
  stashCreate: 'git:stash-create',
  stashApply: 'git:stash-apply',
  stashPop: 'git:stash-pop',
  stashDrop: 'git:stash-drop',
  stashClear: 'git:stash-clear'
} as const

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

export const MENU_IPC_CHANNELS = {
  command: 'menu:command',
  runAction: 'menu:run-action'
} as const

export const BUFFER_IPC_CHANNELS = {
  getSnapshot: 'buffer:get-snapshot',
  openWorkspaceFile: 'buffer:open-workspace-file',
  openConfigDocument: 'buffer:open-config-document',
  refreshCleanConfig: 'buffer:refresh-clean-config',
  updateContent: 'buffer:update-content',
  setEncoding: 'buffer:set-encoding',
  reopenWithEncoding: 'buffer:reopen-with-encoding',
  saveBuffer: 'buffer:save-buffer',
  syncWindowTabs: 'buffer:sync-window-tabs',
  setAutoSavePaused: 'buffer:set-auto-save-paused',
  syncRenamedPath: 'buffer:sync-renamed-path',
  syncDeletedPath: 'buffer:sync-deleted-path',
  reconcileWorkspaceBuffersWithDisk: 'buffer:reconcile-workspace-buffers-with-disk',
  prepareDiscardPaths: 'buffer:prepare-discard-paths',
  finishDiscardPaths: 'buffer:finish-discard-paths',
  clearWorkspaceBuffers: 'buffer:clear-workspace-buffers',
  event: 'buffer:event'
} as const

export const LOG_IPC_CHANNELS = {
  write: 'log:write'
} as const

export const CLIPBOARD_IPC_CHANNELS = {
  writeText: 'clipboard:write-text'
} as const

export const SHELL_IPC_CHANNELS = {
  openExternalUrl: 'shell:open-external-url'
} as const

export const DIAGRAM_IPC_CHANNELS = {
  copyText: 'diagram:copy-text',
  copyImage: 'diagram:copy-image',
  saveFile: 'diagram:save-file'
} as const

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

export const WINDOW_IPC_CHANNELS = {
  getInitContext: 'window:get-init-context',
  detachTabToNewWindow: 'window:detach-tab-to-new-window',
  startTabDrag: 'window:start-tab-drag',
  updateTabDragOutcome: 'window:update-tab-drag-outcome',
  acceptTabDragDrop: 'window:accept-tab-drag-drop',
  endTabDrag: 'window:end-tab-drag',
  dragStateChanged: 'window:drag-state-changed',
  closeCurrent: 'window:close-current',
  closeRequested: 'window:close-requested',
  resolveCloseRequest: 'window:resolve-close-request',
  setCloseFlushEnabled: 'window:set-close-flush-enabled'
} as const

export const TERMINAL_IPC_CHANNELS = {
  listProfiles: 'terminal:list-profiles',
  createSession: 'terminal:create-session',
  write: 'terminal:write',
  resize: 'terminal:resize',
  closeSession: 'terminal:close-session',
  openExternalUrl: 'terminal:open-external-url',
  data: 'terminal:data',
  exit: 'terminal:exit'
} as const

export const UPDATE_IPC_CHANNELS = {
  checkForUpdates: 'update:check-for-updates',
  getStatus: 'update:get-status',
  quitAndInstall: 'update:quit-and-install',
  statusChanged: 'update:status-changed'
} as const
export interface WikiConfigApi {
  get(): Promise<AppConfig>
  update(patch: Partial<AppConfig>): Promise<AppConfig>
  getConfigPath(): Promise<string>
  readRaw(): Promise<string>
  saveRaw(raw: string): Promise<AppConfig>
  toggleFavoriteWorkspace(workspacePath: string, name?: string): Promise<AppConfig>
  removeFavoriteWorkspace(workspacePath: string): Promise<AppConfig>
  onChanged(listener: (config: AppConfig) => void): () => void
}

export interface WikiWorkspaceApi {
  selectFolder(): Promise<string | null>
  open(rootPath: string): Promise<WorkspaceInfo>
  openInNewWindow?(rootPath: string): Promise<OpenWorkspaceInNewWindowResult>
  focusIfOpen?(rootPath: string): Promise<FocusOpenWorkspaceResult>
  readDir(dirPath?: string): Promise<WorkspaceEntry[]>
  listMarkdownFiles(): Promise<WorkspaceEntry[]>
  search?(request: WorkspaceSearchRequest): Promise<WorkspaceSearchResponse>
  searchSymbols?(request: SymbolQueryRequest): Promise<SymbolCandidateMatch[]>
  readFile(filePath: string): Promise<string>
  writeFile(filePath: string, content: string): Promise<void>
  createEntry(
    parentDirPath: string,
    name: string,
    kind: WorkspaceEntryKind,
    initialContent?: string
  ): Promise<WorkspaceEntry>
  renameEntry(targetPath: string, newName: string): Promise<WorkspaceEntry>
  moveEntries(sourcePaths: string[], targetDirPath: string): Promise<WorkspaceMovedEntry[]>
  deleteEntry(targetPath: string): Promise<void>
  ingestImage(input: WorkspaceImageIngestInput): Promise<WorkspaceImageIngestResult>
  getPathForFile(file: File): string
  watch(): Promise<void>
  unwatch(): Promise<void>
  onChanged(listener: (event: WorkspaceChangeEvent) => void): () => void
}

export interface WikiGitApi {
  status(workspacePath: string): Promise<GitStatus>
  init(workspacePath: string): Promise<GitStatus>
  stage(workspacePath: string, paths: string[]): Promise<GitStatus>
  stageAll(workspacePath: string): Promise<GitStatus>
  unstage(workspacePath: string, paths: string[]): Promise<GitStatus>
  unstageAll(workspacePath: string): Promise<GitStatus>
  discard(workspacePath: string, paths: string[]): Promise<GitStatus>
  discardAll(workspacePath: string): Promise<GitStatus>
  commit(workspacePath: string, message: string): Promise<GitStatus>
  branches(workspacePath: string): Promise<GitBranchList>
  checkout(workspacePath: string, branchName: string): Promise<GitStatus>
  pull(workspacePath: string): Promise<GitStatus>
  push(workspacePath: string): Promise<GitStatus>
  fetch(workspacePath: string): Promise<GitStatus>
  autoFetch(workspacePath: string): Promise<GitAutoFetchResult>
  sync(workspacePath: string): Promise<GitSyncResult>
  log(workspacePath: string, options?: GitLogOptions): Promise<GitLogResult>
  commitDetail(workspacePath: string, commitHash: string): Promise<GitCommitDetail>
  diff(workspacePath: string, request: GitDiffRequest): Promise<GitFileDiff>
  diffContents(workspacePath: string, request: GitDiffRequest): Promise<GitDiffDocumentContents>
  readBlobSnapshot(
    workspacePath: string,
    request: GitBlobSnapshotRequest
  ): Promise<GitBlobSnapshot>
  compareRefs(workspacePath: string): Promise<GitCompareRefList>
  compareSummary(
    workspacePath: string,
    request: GitCompareSummaryRequest
  ): Promise<GitCompareSummary>
  stashList(workspacePath: string): Promise<GitStashEntry[]>
  stashDetail(workspacePath: string, stashRef: string): Promise<GitStashDetail>
  stashCreate(workspacePath: string, options: GitStashCreateOptions): Promise<GitStatus>
  stashApply(workspacePath: string, stashRef: string): Promise<GitStatus>
  stashPop(workspacePath: string, stashRef: string): Promise<GitStatus>
  stashDrop(workspacePath: string, stashRef: string): Promise<GitStashEntry[]>
  stashClear(workspacePath: string): Promise<GitStashEntry[]>
}

export interface WikiMenuApi {
  onCommand(listener: (command: AppMenuCommand) => void): () => void
  runAction?(action: MainMenuAction): Promise<void>
}

export interface WikiBufferApi {
  getSnapshot(): Promise<SharedBufferStateSnapshot>
  openWorkspaceFile(
    filePath: string,
    name?: string,
    initialContent?: string
  ): Promise<DocumentBuffer>
  openConfigDocument(): Promise<DocumentBuffer>
  refreshCleanConfig(): Promise<DocumentBuffer | null>
  updateContent(key: string, nextContent: string): Promise<DocumentBuffer | null>
  setEncoding(key: string, encoding: TextEncoding): Promise<DocumentBuffer | null>
  reopenWithEncoding(key: string, encoding: TextEncoding): Promise<DocumentBuffer | null>
  saveBuffer(key: string, options?: SaveBufferOptions): Promise<SaveBufferResult>
  syncWindowTabs(
    bufferKeys: string[],
    options?: SyncWindowTabsOptions
  ): Promise<SharedBufferStateSnapshot>
  setAutoSavePaused(paused: boolean): Promise<void>
  syncRenamedPath(oldPath: string, newPath: string): Promise<BufferKeyRemap[]>
  syncDeletedPath(targetPath: string): Promise<string[]>
  reconcileWorkspaceBuffersWithDisk(
    changeEvent?: WorkspaceChangeEvent
  ): Promise<ReconcileBuffersResult>
  prepareDiscardPaths(targetPaths: readonly string[]): Promise<void>
  finishDiscardPaths(targetPaths: readonly string[], forceSync: boolean): Promise<string[]>
  clearWorkspaceBuffers(): Promise<string[]>
  onEvent(listener: (event: SharedBufferHubEvent) => void): () => void
}

export interface WikiLogApi {
  write(payload: RendererLogPayload): Promise<void>
}

export interface WikiClipboardApi {
  writeText(text: string): Promise<void>
}

export interface WikiShellApi {
  openExternalUrl(url: string): Promise<boolean>
}

export interface WikiDiagramApi {
  copyText(text: string): Promise<void>
  copyImage(pngBytes: Uint8Array): Promise<void>
  saveFile(request: DiagramSaveRequest): Promise<DiagramSaveResult>
}

export interface WikiWindowApi {
  readonly role: WindowRole
  getInitContext(): Promise<WindowInitContext>
  detachTabToNewWindow(payload: TabTransferPayload): Promise<DetachTabToNewWindowResult>
  startTabDrag(input: TabDragStartInput): Promise<ActiveTabDragSession>
  updateTabDragOutcome(
    dragSessionId: string,
    outcome: TabDragResolution
  ): Promise<ActiveTabDragSession | null>
  acceptTabDragDrop(input?: AcceptTabDragDropInput): Promise<AcceptTabDragDropResult>
  endTabDrag(input: TabDragEndInput): Promise<TabDragEndResult>
  onTabDragStateChanged(listener: (session: ActiveTabDragSession | null) => void): () => void
  closeCurrent(): Promise<void>
  onCloseRequested(listener: () => void): () => void
  resolveCloseRequest(approved: boolean): Promise<void>
  setCloseFlushEnabled?(enabled: boolean): Promise<void>
}

export interface WikiWorkspaceStateApi {
  get(rootPath: string): Promise<PersistedWorkspaceState | null>
  save(rootPath: string, update: WorkspaceStateUpdate): Promise<PersistedWorkspaceState>
}

export interface WikiFrontmatterApi {
  getSchema(): Promise<FrontmatterSchemaLoadResult>
  createDefaultSchema(): Promise<FrontmatterSchemaLoadResult>
  saveSchema(schema: WorkspaceFrontmatterSchema): Promise<FrontmatterSchemaLoadResult>
  getFieldValues?(fieldKeys?: string[]): Promise<WorkspaceFrontmatterFieldValuesResponse>
  onSchemaChanged(listener: (result: FrontmatterSchemaLoadResult) => void): () => void
}

export interface WikiTerminalApi {
  listProfiles(): Promise<TerminalShellProfile[]>
  createSession(request: TerminalCreateRequest): Promise<TerminalSessionInfo>
  write(sessionId: string, data: string): Promise<void>
  resize(sessionId: string, cols: number, rows: number): Promise<void>
  closeSession(sessionId: string): Promise<void>
  openExternalUrl(url: string): Promise<boolean>
  onData(listener: (event: TerminalDataEvent) => void): () => void
  onExit(listener: (event: TerminalExitEvent) => void): () => void
}

export interface WikiUpdateApi {
  checkForUpdates(): Promise<AppUpdateStatus>
  getStatus(): Promise<AppUpdateStatus>
  quitAndInstall(): Promise<boolean>
  onStatusChanged(listener: (status: AppUpdateStatus) => void): () => void
}

export interface WikiApi {
  config: WikiConfigApi
  workspace: WikiWorkspaceApi
  workspaceState?: WikiWorkspaceStateApi
  frontmatter?: WikiFrontmatterApi
  git: WikiGitApi
  menu: WikiMenuApi
  buffer: WikiBufferApi
  log?: WikiLogApi
  clipboard?: WikiClipboardApi
  shell?: WikiShellApi
  window?: WikiWindowApi
  diagram?: WikiDiagramApi
  terminal?: WikiTerminalApi
  update?: WikiUpdateApi
}
