import { act } from '@testing-library/react'
import { vi } from 'vitest'
import { EditorView } from '@codemirror/view'
import {
  getImageExtensionForMimeType,
  isSupportedImageFile,
  toMarkdownRelativeImagePath,
  type WorkspaceImageIngestInput,
  type WorkspaceImageIngestResult
} from '@shared/assets'
import {
  type AppConfig,
  cloneAppConfig,
  DEFAULT_APP_CONFIG,
  validateConfigRaw
} from '@shared/config'
import type {
  SharedBufferHubEvent,
  SharedBufferStateSnapshot,
  SyncWindowTabsOptions
} from '@shared/documentBuffer'
import {
  DEFAULT_TEXT_ENCODING,
  type TextEncoding,
  type WriteFileWithEncodingOptions
} from '@shared/encoding'
import {
  FRONTMATTER_SCHEMA_DIR,
  FRONTMATTER_SCHEMA_RELATIVE_PATH
} from '@shared/frontmatter'
import { createEmptyGitStatus, type GitAutoFetchResult } from '@shared/git'
import {
  CONFIG_IPC_CHANNELS,
  MENU_IPC_CHANNELS,
  WINDOW_IPC_CHANNELS,
  type AppMenuCommand,
  type WikiApi,
  type WikiBufferApi,
  type WikiClipboardApi,
  type WikiGitApi,
  type WikiLogApi,
  type WikiWorkspaceApi
} from '@shared/ipc'
import type { IpcNamespaceApi, WIKI_IPC_CONTRACT } from '@shared/ipcContract'
import type { RendererLogPayload } from '@shared/logging'
import {
  WORKSPACE_OUTSIDE_ERROR_MESSAGE,
  hasBlockedPathSegment,
  isPathInsideRoot,
  resolveLexicalPath
} from '@shared/pathSecurity'
import { SharedDocumentBufferHub } from '@shared/sharedDocumentBufferHub'
import type { BeforeInputKeyEventLike } from '@shared/tabDragSession'
import type {
  TerminalCreateRequest,
  TerminalDataEvent,
  TerminalExitEvent,
  TerminalSessionInfo,
  TerminalShellProfile
} from '@shared/terminal'
import { decodeTextWithEncoding, encodeTextWithEncoding } from '@shared/textEncodingCodec'
import type { AppUpdateStatus } from '@shared/update'
import {
  AUXILIARY_WINDOW_DEFAULT_HEIGHT,
  AUXILIARY_WINDOW_DEFAULT_WIDTH,
  MAIN_WINDOW_DEFAULT_HEIGHT,
  MAIN_WINDOW_DEFAULT_WIDTH,
  WINDOW_ROLE_QUERY_PARAM,
  type ScreenLike,
  type TabTransferPayload,
  type WindowBounds,
  type WindowInitContext,
  type WindowRole
} from '@shared/window'
import {
  WindowSessionCoordinator,
  type WindowSessionServices
} from '@shared/windowSessionCoordinator'
import {
  compareWorkspaceEntriesByRelativePath,
  filterTopLevelWorkspaceItems,
  getWorkspaceDisplayName,
  getWorkspacePathKey,
  IGNORED_WORKSPACE_ENTRY_NAMES,
  isMarkdownFileName,
  isNestedOrSameWorkspacePath,
  isSameWorkspacePath,
  joinWorkspacePath,
  recordRecentWorkspace,
  removeFavoriteWorkspace,
  toggleFavoriteWorkspace,
  type WorkspaceChangeEvent,
  type WorkspaceEntry,
  type WorkspaceEntryKind,
  type WorkspaceMovedEntry
} from '@shared/workspace'
import {
  filterSearchableTextContent,
  SCHEMA_DIR_NOT_DIRECTORY_ERROR,
  SCHEMA_TARGET_NOT_FILE_ERROR,
  type SchemaRawReadResult,
  WorkspaceQueryAndSchemaHub,
  type WorkspaceQueryStorageListOptions
} from '@shared/workspaceQueryAndSchema'
import {
  applyWorkspaceStateUpdate,
  clonePersistedWorkspaceState,
  createDefaultWorkspaceStateDocument,
  createEmptyPersistedWorkspaceLayout,
  findWorkspaceStateInDocument,
  normalizeWorkspaceStateDocument,
  type PersistedWorkspaceState,
  type WorkspaceStateDocument
} from '@shared/workspaceState'
import type { ConfigService } from '../../../main/config/ConfigService'
import type { GitService } from '../../../main/git/GitService'
import {
  createInMemoryIpcLoopback,
  type InMemoryLoopbackRenderer
} from '../../../main/ipc/inMemoryIpcLoopback'
import type { WebContentsLike } from '../../../main/ipc/ipcHelpers'
import {
  type BufferWebContentsLike,
  createSharedDocumentBufferHub
} from '../../../main/ipc/registerBufferIpc'
import type {
  SaveDiagramDialogOptions,
  SaveDiagramDialogResult
} from '../../../main/ipc/registerDiagramIpc'
import {
  type MainIpcSession,
  type MainIpcWindowHost,
  registerMainIpc
} from '../../../main/ipc/registerMainIpc'
import type { LogService } from '../../../main/logging/LogService'
import type { TerminalService } from '../../../main/terminal/TerminalService'
import type { AutoUpdateService } from '../../../main/update/AutoUpdateService'
import type { WorkspaceFsService } from '../../../main/workspace/WorkspaceFsService'
import type { WorkspaceStateService } from '../../../main/workspace/WorkspaceStateService'
import { createWikiApi } from '../../../preload/wikiApi'

export interface VirtualDiagramOptions {
  copyImage?: (pngBytes: Uint8Array) => void | Promise<void>
  showSaveDialog?: (options: SaveDiagramDialogOptions) => Promise<SaveDiagramDialogResult>
  writeFile?: (filePath: string, data: Buffer | string) => Promise<void>
}

export interface VirtualFsOptions {
  workspaces?: Record<string, Record<string, string | null>>
  workspacesEncoding?: Record<string, Record<string, TextEncoding>>
  workspaceStates?: Record<string, Partial<PersistedWorkspaceState>>
  selectedFolder?: string | null
  git?: Partial<WikiGitApi>
  diagram?: VirtualDiagramOptions
  log?: WikiLogApi
  clipboard?: Partial<WikiClipboardApi>
  readFile?: (filePath: string, next: () => Promise<string>) => Promise<string>
  writeFile?: (filePath: string, content: string, next: () => Promise<void>) => Promise<void>
  readConfigRaw?: (next: () => Promise<string>) => Promise<string>
  ingestImage?: WikiWorkspaceApi['ingestImage']
  getPathForFile?: WikiWorkspaceApi['getPathForFile']
  screen?: ScreenLike
  mainBounds?: WindowBounds
}

export function normalizePosix(pathValue: string): string {
  return pathValue.replace(/\\/g, '/').replace(/\/+$/, '') || '/'
}

export function parentDirOf(pathValue: string): string {
  const norm = normalizePosix(pathValue)
  const idx = norm.lastIndexOf('/')
  return idx <= 0 ? '/' : norm.slice(0, idx)
}

export function baseNameOf(pathValue: string): string {
  const norm = normalizePosix(pathValue)
  const idx = norm.lastIndexOf('/')
  return idx === -1 ? norm : norm.slice(idx + 1)
}

export function getRawEditorView(editorEl: HTMLElement): EditorView {
  const view = EditorView.findFromDOM(editorEl)
  if (!view) {
    throw new Error('Could not resolve CodeMirror EditorView for element')
  }
  return view
}

export function getRawEditorText(editorEl: HTMLElement): string {
  return getRawEditorView(editorEl).state.doc.toString()
}

export function setRawEditorText(editorEl: HTMLElement, nextText: string): void {
  const view = getRawEditorView(editorEl)
  act(() => {
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: nextText }
    })
  })
}

export function appendRawEditorText(editorEl: HTMLElement, suffix: string): void {
  const view = getRawEditorView(editorEl)
  const end = view.state.doc.length
  act(() => {
    view.dispatch({
      changes: { from: end, to: end, insert: suffix },
      selection: { anchor: end + suffix.length }
    })
  })
}

export function setRawEditorSelection(editorEl: HTMLElement, start: number, end: number): void {
  const view = getRawEditorView(editorEl)
  act(() => {
    view.dispatch({
      selection: { anchor: start, head: end }
    })
  })
}

export function getRawEditorSelection(editorEl: HTMLElement): { start: number; end: number } {
  return {
    start: Number(editorEl.getAttribute('data-selection-start') ?? 0),
    end: Number(editorEl.getAttribute('data-selection-end') ?? 0)
  }
}

export function getRawEditorScroller(editorEl: HTMLElement): HTMLElement {
  return getRawEditorView(editorEl).scrollDOM
}

export async function triggerMenuCommand(
  emitMenuCommand: (command: AppMenuCommand) => void,
  command: AppMenuCommand
): Promise<void> {
  await act(async () => {
    emitMenuCommand(command)
  })
}

export interface CreateInMemoryWindowOptions {
  role?: WindowRole
  initialTabs?: TabTransferPayload[]
  bounds?: WindowBounds
}

export interface InMemoryWindowHandle {
  windowId: number
  sessionId: number
  role: WindowRole
  api: WikiApi
  hub: SharedDocumentBufferHub
  emitMenuCommand: (command: AppMenuCommand) => void
  emitBeforeInput: (input: BeforeInputKeyEventLike) => void
  requestClose: () => void
  getBounds: () => WindowBounds
  getMenuListenerCount: () => number
  getFocusCount: () => number
  getRestoreCount: () => number
  isMinimized: () => boolean
  setMinimized: (minimized: boolean) => void
  isClosed: () => boolean
  getInitContext: () => WindowInitContext
  destroy: () => void
}

/**
 * Creates a WikiBufferApi facade backed directly by a SharedDocumentBufferHub instance.
 * Retained for isolated store unit tests that exercise buffer sync without the full IPC stack.
 */
export function createHubBufferApi(
  hub: SharedDocumentBufferHub,
  windowId: number,
  bufferListeners: Set<(event: SharedBufferHubEvent) => void>,
  isWindowDestroyed: () => boolean = () => false,
  onSyncWindowTabs: (
    bufferKeys: readonly string[],
    options?: SyncWindowTabsOptions
  ) => SharedBufferStateSnapshot = (bufferKeys, options) =>
    hub.syncWindowTabs(windowId, bufferKeys, options)
): IpcNamespaceApi<typeof WIKI_IPC_CONTRACT.buffer> & WikiBufferApi {
  return {
    async getSnapshot() {
      return hub.getSnapshot(windowId)
    },
    async openWorkspaceFile(filePath, name, initialContent) {
      return hub.openWorkspaceFile(filePath, name, initialContent, windowId)
    },
    async openConfigDocument() {
      return hub.openConfigDocument(windowId)
    },
    async refreshCleanConfig() {
      return hub.refreshCleanConfig()
    },
    async updateContent(key, nextContent) {
      return hub.updateContent(key, nextContent)
    },
    async setEncoding(key, encoding) {
      return hub.setEncoding(key, encoding)
    },
    async reopenWithEncoding(key, encoding) {
      return hub.reopenWithEncoding(key, encoding)
    },
    async saveBuffer(key, options) {
      return hub.saveBuffer(key, options)
    },
    async syncWindowTabs(bufferKeys, options) {
      return onSyncWindowTabs(bufferKeys, options)
    },
    async setAutoSavePaused(paused) {
      hub.setAutoSavePaused(windowId, paused)
    },
    async syncRenamedPath(oldPath, newPath) {
      return hub.syncRenamedPath(oldPath, newPath)
    },
    async syncDeletedPath(targetPath) {
      return hub.syncDeletedPath(targetPath)
    },
    async reconcileWorkspaceBuffersWithDisk(changeEvent) {
      return hub.reconcileWorkspaceBuffersWithDisk(changeEvent)
    },
    async prepareDiscardPaths(targetPaths) {
      return hub.prepareWorkspacePathsForDiscard(targetPaths)
    },
    async finishDiscardPaths(targetPaths, forceSync) {
      return hub.finishWorkspacePathsDiscard(targetPaths, forceSync)
    },
    async clearWorkspaceBuffers() {
      return hub.clearWorkspaceBuffers()
    },
    onEvent(listener) {
      if (isWindowDestroyed()) {
        return () => undefined
      }
      bufferListeners.add(listener)
      return () => {
        bufferListeners.delete(listener)
      }
    }
  }
}

export interface MultiWindowWikiHarness {
  createWindow: (options?: CreateInMemoryWindowOptions) => InMemoryWindowHandle
  getMainWindows: () => InMemoryWindowHandle[]
  getAuxiliaryWindows: (mainWindowId?: number) => InMemoryWindowHandle[]
  getWatchState: () => {
    active: boolean
    watchCalls: number
    unwatchCalls: number
    auxWatchCalls: number
    auxUnwatchCalls: number
  }
  emitExternalChange: (patch: Partial<AppConfig>) => void
  emitWorkspaceChange: (event: WorkspaceChangeEvent) => void
  getListenerCount: () => number
  getFilesSnapshot: () => Map<string, string>
  getFileEncoding: (filePath: string) => TextEncoding
  readDirCalls: string[]
  copiedTexts: string[]
  emitTerminalData: (sessionId: string, data: string) => void
  emitTerminalExit: (sessionId: string, exitCode: number | null, signal?: number) => void
  emitUpdateStatus: (status: AppUpdateStatus) => void
  getTerminalSessions: () => TerminalSessionInfo[]
  getTerminalClosedIds: () => string[]
  getTerminalWrites: () => Array<{ sessionId: string; data: string }>
  getTerminalResizes: () => Array<{ sessionId: string; cols: number; rows: number }>
  hub: SharedDocumentBufferHub
  dispose: () => void
}

interface InMemorySessionServices extends WindowSessionServices {
  readonly sessionId: number
  readonly hub: SharedDocumentBufferHub
  readonly queryAndSchemaHub: WorkspaceQueryAndSchemaHub
  readonly workspaceService: WorkspaceFsService
  readonly terminalService: InMemoryTerminalService
  readonly ipcSession: MainIpcSession & { getTargets: () => BufferWebContentsLike[] }
  activeRoot: string | null
  workspaceListeners: Set<(event: WorkspaceChangeEvent) => void>
  rootChangedListeners: Set<(rootPath: string | null) => Promise<void> | void>
  schemaWatchers: Set<() => void>
  auxiliaryHandles: InMemoryWindowHandle[]
  watchActive: boolean
  watchCalls: number
  unwatchCalls: number
  auxWatchCalls: number
  auxUnwatchCalls: number
}

interface InMemoryTerminalService {
  service: TerminalService
  emitData: (event: TerminalDataEvent) => void
  emitExit: (event: TerminalExitEvent) => void
  ownsSession: (sessionId: string) => boolean
  dispose: () => void
}

interface InMemoryDiagramImage {
  isEmpty(): boolean
  readonly bytes: Uint8Array
}

const DEFAULT_TERMINAL_PROFILES: TerminalShellProfile[] = [
  { id: 'pwsh', label: 'PowerShell', executable: 'pwsh.exe', args: ['-NoLogo'], isDefault: true },
  { id: 'cmd', label: 'Command Prompt', executable: 'cmd.exe', args: [], isDefault: false }
]

function createInMemoryGitService(overrides: Partial<WikiGitApi> = {}): GitService {
  const defaults: WikiGitApi = {
    status: async (workspacePath) => createEmptyGitStatus(false, workspacePath),
    init: async (workspacePath) => ({
      ...createEmptyGitStatus(true, workspacePath),
      branch: 'main',
      isUnborn: true
    }),
    stage: async (workspacePath) => createEmptyGitStatus(true, workspacePath),
    stageAll: async (workspacePath) => createEmptyGitStatus(true, workspacePath),
    unstage: async (workspacePath) => createEmptyGitStatus(true, workspacePath),
    unstageAll: async (workspacePath) => createEmptyGitStatus(true, workspacePath),
    discard: async (workspacePath) => createEmptyGitStatus(true, workspacePath),
    discardAll: async (workspacePath) => createEmptyGitStatus(true, workspacePath),
    commit: async (workspacePath) => createEmptyGitStatus(true, workspacePath),
    branches: async () => ({ current: null, isDetached: false, branches: [] }),
    checkout: async (workspacePath) => createEmptyGitStatus(true, workspacePath),
    pull: async (workspacePath) => createEmptyGitStatus(true, workspacePath),
    push: async (workspacePath) => createEmptyGitStatus(true, workspacePath),
    fetch: async (workspacePath) => createEmptyGitStatus(true, workspacePath),
    autoFetch: async (workspacePath): Promise<GitAutoFetchResult> => ({
      status: await defaults.status(workspacePath),
      skipped: 'no-remote'
    }),
    sync: async (workspacePath) => ({
      status: createEmptyGitStatus(true, workspacePath),
      pulled: true,
      pushed: true,
      summary: '동기화 완료'
    }),
    log: async () => ({ commits: [], hasMore: false }),
    commitDetail: async (_workspacePath, commitHash) => ({
      hash: commitHash,
      shortHash: commitHash.slice(0, 7),
      parents: [],
      subject: '',
      body: '',
      authorName: '',
      authorEmail: '',
      committedAt: '',
      files: []
    }),
    diff: async (_workspacePath, request) => ({
      path: request.path,
      ...(request.origPath ? { origPath: request.origPath } : {}),
      status: request.status,
      isBinary: false,
      isTruncated: false,
      existsInWorkspace: true,
      rawPatch: ''
    }),
    diffContents: async () => ({
      oldContent: null,
      newContent: null,
      oldLabel: 'HEAD',
      newLabel: 'Working Tree',
      isBinary: false,
      isTruncated: false
    }),
    readBlobSnapshot: async (_workspacePath, request) => ({
      path: request.path,
      scope: request.scope,
      isBinary: false,
      isTruncated: false,
      existsInWorkspace: true,
      encoding: 'utf-8',
      content: ''
    }),
    compareRefs: async () => ({
      defaultBaseRef: null,
      currentRef: null,
      worktrees: [],
      localBranches: [],
      remoteBranches: []
    }),
    compareSummary: async (_workspacePath, request) => ({
      baseRef: request.baseRef,
      compareRef: request.compareRef,
      mode: request.mode,
      mergeBaseHash: null,
      totalAdditions: 0,
      totalDeletions: 0,
      files: [],
      commits: []
    }),
    stashList: async () => [],
    stashDetail: async (_workspacePath, stashRef) => ({
      ref: stashRef,
      hash: '0000000000000000000000000000000000000000',
      branch: null,
      message: '',
      createdAt: '',
      files: []
    }),
    stashCreate: async (workspacePath) => createEmptyGitStatus(true, workspacePath),
    stashApply: async (workspacePath) => createEmptyGitStatus(true, workspacePath),
    stashPop: async (workspacePath) => createEmptyGitStatus(true, workspacePath),
    stashDrop: async () => [],
    stashClear: async () => [],
    ...overrides
  }
  return defaults as unknown as GitService
}

function createInMemoryLogService(rendererLog?: WikiLogApi): LogService {
  const noop = async (): Promise<void> => {}
  return {
    write: async (entry: Record<string, unknown>) => {
      if (entry.process === 'renderer' && rendererLog) {
        const payload: RendererLogPayload = {
          level: entry.level as RendererLogPayload['level'],
          category: entry.category as RendererLogPayload['category'],
          message: entry.message as string,
          ...(entry.data !== undefined ? { data: entry.data as Record<string, unknown> } : {}),
          ...(entry.error !== undefined ? { error: entry.error as RendererLogPayload['error'] } : {})
        }
        await rendererLog.write(payload)
      }
    },
    debug: noop,
    info: noop,
    warn: noop,
    error: noop
  } as unknown as LogService
}

/**
 * Creates a multi-window in-memory WikiApi test harness that runs every IPC call through the
 * production `createWikiApi` -> in-memory IPC loopback -> `registerMainIpc` -> backing adapters
 * seam, including real session, workspace-root, and protocol security guards.
 */
export function createMultiWindowWikiHarness(
  initialOverrides: Partial<AppConfig> = {},
  fsOptions: VirtualFsOptions = {}
): MultiWindowWikiHarness {
  const loopback = createInMemoryIpcLoopback()
  const configPath = 'C:\\Users\\test\\AppData\\Roaming\\wiki-editor\\config.json'
  let configState: AppConfig = {
    ...cloneAppConfig(DEFAULT_APP_CONFIG),
    ...initialOverrides
  }
  const configListeners = new Set<(config: AppConfig) => void>()

  const dirs = new Set<string>()
  const files = new Map<string, string>()
  const fileEncodings = new Map<string, TextEncoding>()
  const readDirCalls: string[] = []
  const copiedTexts: string[] = []

  const terminalSessions = new Map<string, TerminalSessionInfo>()
  const terminalClosedIds: string[] = []
  const terminalWrites: Array<{ sessionId: string; data: string }> = []
  const terminalResizes: Array<{ sessionId: string; cols: number; rows: number }> = []
  const terminalServices = new Set<InMemoryTerminalService>()
  let nextTerminalSessionSeq = 1

  const updateListeners = new Set<(status: AppUpdateStatus) => void>()
  let currentUpdateStatus: AppUpdateStatus = { state: 'idle' }

  const seededWorkspaces: Record<string, PersistedWorkspaceState> = {}
  for (const [rawKey, partial] of Object.entries(fsOptions.workspaceStates ?? {})) {
    const rootPath = partial.rootPath ?? rawKey
    seededWorkspaces[rawKey] = {
      rootPath,
      updatedAt: partial.updatedAt ?? new Date().toISOString(),
      expandedDirs: partial.expandedDirs ?? [],
      layout: partial.layout ?? createEmptyPersistedWorkspaceLayout()
    }
  }
  let workspaceStateDoc: WorkspaceStateDocument = fsOptions.workspaceStates
    ? normalizeWorkspaceStateDocument({ version: 1, workspaces: seededWorkspaces })
    : createDefaultWorkspaceStateDocument()

  const selectedFolder: string | null = fsOptions.selectedFolder ?? null
  let nextWindowId = 1
  const mainHandles: InMemoryWindowHandle[] = []
  const auxiliaryHandles: InMemoryWindowHandle[] = []
  const handlesByWindowId = new Map<number, InMemoryWindowHandle>()
  const renderersByWindowId = new Map<number, InMemoryLoopbackRenderer>()
  const windowIdsBySender = new WeakMap<object, number>()
  const allServicesById = new Map<number, InMemorySessionServices>()
  const screen: ScreenLike = fsOptions.screen ?? {
    getDisplayNearestPoint: () => ({
      workArea: { x: 0, y: 0, width: 1920, height: 1080 }
    })
  }

  for (const [rootRaw, entries] of Object.entries(fsOptions.workspaces ?? {})) {
    const root = normalizePosix(rootRaw)
    dirs.add(root)
    for (const [relRaw, content] of Object.entries(entries)) {
      const rel = relRaw.replace(/\\/g, '/').replace(/^\/+/, '')
      const parts = rel.split('/').filter(Boolean)
      let cursor = root
      for (let i = 0; i < parts.length; i += 1) {
        cursor = `${cursor}/${parts[i]}`
        const isLast = i === parts.length - 1
        if (isLast && content !== null) {
          files.set(cursor, content)
          const seededEncoding = fsOptions.workspacesEncoding?.[rootRaw]?.[relRaw]
          if (seededEncoding) {
            fileEncodings.set(cursor, seededEncoding)
          }
        } else {
          dirs.add(cursor)
        }
      }
    }
  }

  const applyAndBroadcastConfig = (nextState: AppConfig): AppConfig => {
    configState = cloneAppConfig(nextState)
    const snapshot = cloneAppConfig(configState)
    for (const listener of configListeners) {
      listener(snapshot)
    }
    return cloneAppConfig(snapshot)
  }

  const configService = {
    get: async () => cloneAppConfig(configState),
    update: async (patch: Partial<AppConfig>) =>
      applyAndBroadcastConfig({ ...configState, ...patch, version: 1 }),
    getConfigPath: () => configPath,
    readRaw: async () => {
      const readDefault = async (): Promise<string> => JSON.stringify(configState, null, 2)
      return fsOptions.readConfigRaw ? fsOptions.readConfigRaw(readDefault) : readDefault()
    },
    saveRaw: async (raw: string) => applyAndBroadcastConfig(validateConfigRaw(raw)),
    toggleFavoriteWorkspace: async (workspacePath: string, name?: string) =>
      applyAndBroadcastConfig({
        ...configState,
        favoriteWorkspaces: toggleFavoriteWorkspace(
          configState.favoriteWorkspaces,
          workspacePath,
          name
        )
      }),
    removeFavoriteWorkspace: async (workspacePath: string) =>
      applyAndBroadcastConfig({
        ...configState,
        favoriteWorkspaces: removeFavoriteWorkspace(configState.favoriteWorkspaces, workspacePath)
      }),
    recordRecentWorkspace: async (workspacePath: string) =>
      applyAndBroadcastConfig({
        ...configState,
        recentWorkspaces: recordRecentWorkspace(configState.recentWorkspaces, workspacePath)
      }),
    onChanged: (listener: (config: AppConfig) => void) => {
      configListeners.add(listener)
      return () => {
        configListeners.delete(listener)
      }
    }
  } as unknown as ConfigService

  const workspaceStateService = {
    getWorkspaceState: async (rootPath: string) =>
      findWorkspaceStateInDocument(workspaceStateDoc, rootPath),
    saveWorkspaceState: async (
      rootPath: string,
      update: Parameters<typeof applyWorkspaceStateUpdate>[2]
    ) => {
      const { document: nextDoc, workspaceState } = applyWorkspaceStateUpdate(
        workspaceStateDoc,
        rootPath,
        update
      )
      workspaceStateDoc = nextDoc
      return clonePersistedWorkspaceState(workspaceState)
    }
  } as unknown as WorkspaceStateService

  const updateService = {
    checkForUpdates: async () => currentUpdateStatus,
    getStatus: () => currentUpdateStatus,
    quitAndInstall: async () => false,
    onStatusChanged: (listener: (status: AppUpdateStatus) => void) => {
      updateListeners.add(listener)
      return () => {
        updateListeners.delete(listener)
      }
    }
  } as unknown as AutoUpdateService

  const logService = createInMemoryLogService(fsOptions.log)
  const gitService = createInMemoryGitService(fsOptions.git)

  const listSessionWorkspaceFiles = (
    session: InMemorySessionServices,
    options: WorkspaceQueryStorageListOptions = {}
  ): WorkspaceEntry[] => {
    if (!session.activeRoot) {
      throw new Error('열린 워크스페이스가 없습니다.')
    }
    const prefix = `${session.activeRoot}/`
    const entries: WorkspaceEntry[] = []
    for (const filePath of files.keys()) {
      if (options.signal?.aborted) {
        return []
      }
      if (!isPathInsideRoot(session.activeRoot, filePath)) continue
      const relativePath = filePath.slice(prefix.length)
      if (hasBlockedPathSegment(relativePath, IGNORED_WORKSPACE_ENTRY_NAMES)) {
        continue
      }
      const name = baseNameOf(filePath)
      if (options.filterFileName && !options.filterFileName(name)) {
        continue
      }
      entries.push({
        name,
        path: filePath,
        relativePath,
        kind: 'file'
      })
    }
    return entries.sort(compareWorkspaceEntriesByRelativePath)
  }

  const notifySessionSchemaWatchers = (session: InMemorySessionServices): void => {
    for (const watcher of [...session.schemaWatchers]) {
      watcher()
    }
  }

  const readVirtualFileEntry = (
    session: InMemorySessionServices,
    filePath: string
  ): { normalized: string; content: string } => {
    const normalized = resolveVirtualTargetInSession(session, filePath)
    const content = files.get(normalized)
    if (content === undefined) {
      throw new Error(`파일을 찾을 수 없습니다: ${filePath}`)
    }
    return { normalized, content }
  }

  const dispatchTerminalEvent = (
    sessionId: string,
    notify: (service: InMemoryTerminalService) => void
  ): void => {
    for (const service of terminalServices) {
      if (service.ownsSession(sessionId)) {
        notify(service)
        return
      }
    }
    for (const service of terminalServices) {
      notify(service)
    }
  }

  const resolveVirtualTargetInSession = (
    session: InMemorySessionServices,
    rawPath: string
  ): string => {
    const resolved = normalizePosix(resolveLexicalPath(rawPath))
    if (session.activeRoot && !isPathInsideRoot(session.activeRoot, resolved)) {
      throw new Error(WORKSPACE_OUTSIDE_ERROR_MESSAGE)
    }
    return resolved
  }

  const listDir = (session: InMemorySessionServices, dirPath: string): WorkspaceEntry[] => {
    const target = resolveVirtualTargetInSession(
      session,
      dirPath === '.' && session.activeRoot ? session.activeRoot : dirPath
    )
    readDirCalls.push(target)
    if (!dirs.has(target)) {
      throw new Error(`폴더를 찾을 수 없습니다: ${dirPath}`)
    }
    const entries: WorkspaceEntry[] = []
    for (const dir of dirs) {
      if (dir !== target && parentDirOf(dir) === target) {
        const name = baseNameOf(dir)
        entries.push({
          name,
          path: dir,
          relativePath: session.activeRoot ? dir.slice(session.activeRoot.length + 1) : name,
          kind: 'directory'
        })
      }
    }
    for (const file of files.keys()) {
      if (parentDirOf(file) === target) {
        const name = baseNameOf(file)
        entries.push({
          name,
          path: file,
          relativePath: session.activeRoot ? file.slice(session.activeRoot.length + 1) : name,
          kind: 'file'
        })
      }
    }
    return entries.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
    })
  }

  const inspectVirtualSchemaTarget = (
    rootPath: string
  ): { schemaDir: string; schemaPath: string; invalidError?: string } => {
    const schemaDir = joinWorkspacePath(rootPath, FRONTMATTER_SCHEMA_DIR)
    const schemaPath = joinWorkspacePath(rootPath, FRONTMATTER_SCHEMA_RELATIVE_PATH)
    if (files.has(schemaDir)) {
      return {
        schemaDir,
        schemaPath,
        invalidError: SCHEMA_DIR_NOT_DIRECTORY_ERROR
      }
    }
    if (dirs.has(schemaPath)) {
      return {
        schemaDir,
        schemaPath,
        invalidError: SCHEMA_TARGET_NOT_FILE_ERROR
      }
    }
    return { schemaDir, schemaPath }
  }

  const relocateVirtualEntry = (
    session: InMemorySessionServices,
    oldPath: string,
    nextPath: string,
    kind: WorkspaceEntryKind
  ): WorkspaceEntry => {
    if (kind === 'file') {
      const content = files.get(oldPath)!
      files.delete(oldPath)
      files.set(nextPath, content)
    } else {
      const movedDirs = [...dirs].filter((d) => d === oldPath || d.startsWith(`${oldPath}/`))
      const movedFiles = [...files.entries()].filter(([f]) => f.startsWith(`${oldPath}/`))
      for (const d of movedDirs) {
        dirs.delete(d)
        dirs.add(nextPath + d.slice(oldPath.length))
      }
      for (const [f, c] of movedFiles) {
        files.delete(f)
        files.set(nextPath + f.slice(oldPath.length), c)
      }
    }
    return {
      name: baseNameOf(nextPath),
      path: nextPath,
      relativePath: session.activeRoot
        ? nextPath.slice(session.activeRoot.length + 1)
        : baseNameOf(nextPath),
      kind
    }
  }

  const findVirtualDir = (rawPath: string): string | null => {
    const normalized = normalizePosix(rawPath)
    if (dirs.has(normalized)) {
      return normalized
    }
    for (const dir of dirs) {
      if (isSameWorkspacePath(dir, normalized)) {
        return dir
      }
    }
    return null
  }

  const resolveVirtualWorkspacePath = async (rawPath: string): Promise<string> => {
    const trimmed = rawPath.trim()
    if (!trimmed) {
      throw new Error('워크스페이스 경로가 비어 있습니다.')
    }
    const normalized = normalizePosix(trimmed)
    if (files.has(normalized)) {
      throw new Error('선택한 경로는 폴더가 아닙니다.')
    }
    const resolvedDir = findVirtualDir(trimmed)
    if (!resolvedDir) {
      throw new Error(`워크스페이스 폴더를 찾을 수 없습니다: ${rawPath}`)
    }
    return resolvedDir
  }

  const resolveWindowIdFromSender = (sender: unknown): number | undefined => {
    if (!sender || typeof sender !== 'object') {
      return undefined
    }
    return windowIdsBySender.get(sender)
  }

  const getLiveRenderers = (
    predicate?: (handle: InMemoryWindowHandle) => boolean
  ): BufferWebContentsLike[] => {
    const targets: BufferWebContentsLike[] = []
    for (const [windowId, renderer] of renderersByWindowId) {
      if (renderer.sender.isDestroyed()) continue
      if (predicate) {
        const handle = handlesByWindowId.get(windowId)
        if (!handle || !predicate(handle)) continue
      }
      targets.push(renderer.sender)
    }
    return targets
  }

  const mapWindowIdsToTargets = (windowIds: number[]): WebContentsLike[] => {
    const targets: WebContentsLike[] = []
    for (const windowId of windowIds) {
      const renderer = renderersByWindowId.get(windowId)
      if (renderer && !renderer.sender.isDestroyed()) {
        targets.push(renderer.sender)
      }
    }
    return targets
  }

  const createInMemoryTerminalService = (
    getActiveRoot: () => string | null
  ): InMemoryTerminalService => {
    const dataListeners = new Set<(event: TerminalDataEvent) => void>()
    const exitListeners = new Set<(event: TerminalExitEvent) => void>()
    const ownedSessionIds = new Set<string>()

    const closeSingle = (sessionId: string): void => {
      if (!ownedSessionIds.has(sessionId)) return
      terminalClosedIds.push(sessionId)
      const existing = terminalSessions.get(sessionId)
      if (existing) {
        terminalSessions.set(sessionId, { ...existing, isRunning: false })
      }
    }

    const service = {
      listProfiles: async () =>
        DEFAULT_TERMINAL_PROFILES.map((profile) => ({ ...profile, args: [...profile.args] })),
      createSession: async (request: TerminalCreateRequest) => {
        const activeRoot = getActiveRoot()
        if (!activeRoot) {
          throw new Error('열린 워크스페이스가 없습니다.')
        }
        const profile =
          DEFAULT_TERMINAL_PROFILES.find((candidate) => candidate.id === request.profileId) ??
          DEFAULT_TERMINAL_PROFILES[0]
        const id = `term-${nextTerminalSessionSeq++}`
        const info: TerminalSessionInfo = {
          id,
          profileId: profile.id,
          title: profile.label,
          cwd: activeRoot,
          pid: 1000 + nextTerminalSessionSeq,
          isRunning: true
        }
        ownedSessionIds.add(id)
        terminalSessions.set(id, info)
        return { ...info }
      },
      write: (sessionId: string, data: string) => {
        terminalWrites.push({ sessionId, data })
      },
      resize: (sessionId: string, cols: number, rows: number) => {
        terminalResizes.push({ sessionId, cols, rows })
      },
      closeSession: (sessionId: string) => {
        closeSingle(sessionId)
      },
      closeAllSessions: () => {
        for (const id of [...ownedSessionIds]) {
          closeSingle(id)
        }
      },
      onData: (listener: (event: TerminalDataEvent) => void) => {
        dataListeners.add(listener)
        return () => {
          dataListeners.delete(listener)
        }
      },
      onExit: (listener: (event: TerminalExitEvent) => void) => {
        exitListeners.add(listener)
        return () => {
          exitListeners.delete(listener)
        }
      }
    } as unknown as TerminalService

    const entry: InMemoryTerminalService = {
      service,
      emitData: (event) => {
        for (const listener of [...dataListeners]) {
          listener(event)
        }
      },
      emitExit: (event) => {
        const existing = terminalSessions.get(event.sessionId)
        if (existing) {
          terminalSessions.set(event.sessionId, { ...existing, isRunning: false })
        }
        for (const listener of [...exitListeners]) {
          listener(event)
        }
      },
      ownsSession: (sessionId) => ownedSessionIds.has(sessionId),
      dispose: () => {
        dataListeners.clear()
        exitListeners.clear()
        ownedSessionIds.clear()
        terminalServices.delete(entry)
      }
    }
    terminalServices.add(entry)
    return entry
  }

  let coordinator!: WindowSessionCoordinator<InMemorySessionServices>

  coordinator = new WindowSessionCoordinator<InMemorySessionServices>({
    screen,
    resolveValidWorkspacePath: resolveVirtualWorkspacePath,
    tryResolveWorkspacePath: async (rawPath) => {
      const trimmed = rawPath.trim()
      return trimmed ? findVirtualDir(trimmed) : null
    },
    createSessionServices: (sessionId) => {
      let activeRoot: string | null = null
      const workspaceListeners = new Set<(event: WorkspaceChangeEvent) => void>()
      const rootChangedListeners = new Set<(rootPath: string | null) => Promise<void> | void>()
      const schemaWatchers = new Set<() => void>()

      let session!: InMemorySessionServices

      const workspaceService = {
        getWorkspaceRoot: () => activeRoot,
        readDir: async (dirPath?: string) => {
          if (!activeRoot) throw new Error('열린 워크스페이스가 없습니다.')
          return listDir(session, dirPath ?? activeRoot)
        },
        listMarkdownFiles: async () =>
          listSessionWorkspaceFiles(session, { filterFileName: isMarkdownFileName }),
        readFile: async (filePath: string) => {
          const readDefault = async (): Promise<string> =>
            readVirtualFileEntry(session, filePath).content
          return fsOptions.readFile ? fsOptions.readFile(filePath, readDefault) : readDefault()
        },
        readFileWithEncoding: async (filePath: string, forcedEncoding?: TextEncoding) => {
          const readDefault = async (): Promise<{ content: string; encoding: TextEncoding }> => {
            const { normalized, content } = readVirtualFileEntry(session, filePath)
            const storedEncoding = fileEncodings.get(normalized) ?? DEFAULT_TEXT_ENCODING
            if (!forcedEncoding || forcedEncoding === storedEncoding) {
              return { content, encoding: storedEncoding }
            }
            const rawBytes = encodeTextWithEncoding(content, storedEncoding, { allowLossy: true })
            return {
              content: decodeTextWithEncoding(rawBytes, forcedEncoding),
              encoding: forcedEncoding
            }
          }
          if (!fsOptions.readFile) {
            return readDefault()
          }
          let cachedEncoding: TextEncoding | undefined
          const content = await fsOptions.readFile(filePath, async () => {
            const result = await readDefault()
            cachedEncoding = result.encoding
            return result.content
          })
          const encoding =
            cachedEncoding ??
            forcedEncoding ??
            fileEncodings.get(resolveVirtualTargetInSession(session, filePath)) ??
            DEFAULT_TEXT_ENCODING
          return { content, encoding }
        },
        writeFile: async (
          filePath: string,
          content: string,
          options?: WriteFileWithEncodingOptions
        ) => {
          const writeDefault = async (): Promise<void> => {
            const normalized = resolveVirtualTargetInSession(session, filePath)
            if (!files.has(normalized) && !dirs.has(parentDirOf(normalized))) {
              throw new Error(`경로를 찾을 수 없습니다: ${filePath}`)
            }
            const encoding = options?.encoding ?? DEFAULT_TEXT_ENCODING
            const encodedBytes = encodeTextWithEncoding(content, encoding, {
              allowLossy: options?.allowLossy
            })
            const persistedContent =
              encoding === 'euc-kr' && options?.allowLossy
                ? decodeTextWithEncoding(encodedBytes, 'euc-kr')
                : content
            fileEncodings.set(normalized, encoding)
            files.set(normalized, persistedContent)
            if (
              activeRoot &&
              normalized === `${activeRoot}/${FRONTMATTER_SCHEMA_RELATIVE_PATH}`
            ) {
              notifySessionSchemaWatchers(session)
            }
          }
          if (fsOptions.writeFile) {
            await fsOptions.writeFile(filePath, content, writeDefault)
            return
          }
          await writeDefault()
        },
        createEntry: async (
          parentDirPath: string,
          name: string,
          kind: WorkspaceEntryKind,
          initialContent = ''
        ) => {
          if (!activeRoot) throw new Error('열린 워크스페이스가 없습니다.')
          const parent = resolveVirtualTargetInSession(
            session,
            parentDirPath === '.' ? activeRoot : parentDirPath
          )
          const target = resolveVirtualTargetInSession(session, `${parent}/${name}`)
          if (dirs.has(target) || files.has(target)) {
            throw new Error(`이미 존재하는 파일 또는 폴더입니다: ${name}`)
          }
          if (kind === 'directory') {
            dirs.add(target)
          } else {
            files.set(target, initialContent)
          }
          return {
            name,
            path: target,
            relativePath: target.slice(activeRoot.length + 1),
            kind
          }
        },
        renameEntry: async (targetPath: string, newName: string) => {
          if (!activeRoot) throw new Error('열린 워크스페이스가 없습니다.')
          const target = resolveVirtualTargetInSession(session, targetPath)
          const next = resolveVirtualTargetInSession(session, `${parentDirOf(target)}/${newName}`)
          if (dirs.has(next) || files.has(next)) {
            throw new Error(`이미 존재하는 이름입니다: ${newName}`)
          }
          if (files.has(target)) {
            return relocateVirtualEntry(session, target, next, 'file')
          }
          if (dirs.has(target)) {
            return relocateVirtualEntry(session, target, next, 'directory')
          }
          throw new Error(`경로를 찾을 수 없습니다: ${targetPath}`)
        },
        moveEntries: async (
          sourcePaths: string[],
          targetDirPath: string
        ): Promise<WorkspaceMovedEntry[]> => {
          if (!activeRoot) throw new Error('열린 워크스페이스가 없습니다.')
          const targetDir = resolveVirtualTargetInSession(
            session,
            targetDirPath === '.' ? activeRoot : targetDirPath
          )
          if (!dirs.has(targetDir)) {
            throw new Error(`폴더를 찾을 수 없습니다: ${targetDirPath}`)
          }
          if (sourcePaths.length === 0) return []

          const resolved: Array<{ path: string; kind: WorkspaceEntryKind }> = []
          for (const rawSource of sourcePaths) {
            const source = resolveVirtualTargetInSession(
              session,
              rawSource === '.' ? activeRoot : rawSource
            )
            if (source === activeRoot) {
              throw new Error('워크스페이스 루트 폴더는 이동할 수 없습니다.')
            }
            if (dirs.has(source)) {
              resolved.push({ path: source, kind: 'directory' })
            } else if (files.has(source)) {
              resolved.push({ path: source, kind: 'file' })
            } else {
              throw new Error(`경로를 찾을 수 없습니다: ${rawSource}`)
            }
          }

          const topLevel = filterTopLevelWorkspaceItems(
            resolved,
            (item) => item.path,
            (item) => item.kind === 'directory'
          )

          const plannedKeys = new Set<string>()
          const existingKeys = new Set(
            [...dirs, ...files.keys()].map((item) => getWorkspacePathKey(item))
          )
          const plans: Array<{ oldPath: string; nextPath: string; kind: WorkspaceEntryKind }> = []

          for (const item of topLevel) {
            if (
              item.kind === 'directory' &&
              isNestedOrSameWorkspacePath(targetDir, item.path)
            ) {
              throw new Error('폴더를 자기 자신이나 하위 폴더로 이동할 수 없습니다.')
            }
            if (parentDirOf(item.path) === targetDir) {
              continue
            }
            const name = baseNameOf(item.path)
            const nextPath = `${targetDir}/${name}`
            const nextKey = getWorkspacePathKey(nextPath)
            if (plannedKeys.has(nextKey) || existingKeys.has(nextKey)) {
              throw new Error(`이미 존재하는 이름입니다: ${name}`)
            }
            plannedKeys.add(nextKey)
            plans.push({ oldPath: item.path, nextPath, kind: item.kind })
          }

          const moved: WorkspaceMovedEntry[] = []
          for (const plan of plans) {
            moved.push({
              oldPath: plan.oldPath,
              entry: relocateVirtualEntry(session, plan.oldPath, plan.nextPath, plan.kind)
            })
          }
          return moved
        },
        deleteEntry: async (targetPath: string) => {
          const target = resolveVirtualTargetInSession(session, targetPath)
          if (files.has(target)) {
            files.delete(target)
            notifySessionSchemaWatchers(session)
            return
          }
          if (dirs.has(target)) {
            for (const d of [...dirs]) {
              if (d === target || d.startsWith(`${target}/`)) dirs.delete(d)
            }
            for (const f of [...files.keys()]) {
              if (f.startsWith(`${target}/`)) files.delete(f)
            }
            notifySessionSchemaWatchers(session)
            return
          }
          throw new Error(`경로를 찾을 수 없습니다: ${targetPath}`)
        },
        ingestImage: async (
          input: WorkspaceImageIngestInput
        ): Promise<WorkspaceImageIngestResult> => {
          if (fsOptions.ingestImage) {
            return fsOptions.ingestImage(input)
          }
          if (!activeRoot) {
            throw new Error('열린 워크스페이스가 없습니다.')
          }
          const docPosix = normalizePosix(input.documentPath)
          const docDir = parentDirOf(docPosix)

          const saveAsset = (stem: string, ext: string): WorkspaceImageIngestResult => {
            const assetsDir = `${docDir}/assets`
            dirs.add(assetsDir)
            for (let index = 0; index < 100; index += 1) {
              const nextStem = index === 0 ? stem : `${stem}-${index}`
              const fileName = `${nextStem}${ext}`
              const savedPath = `${assetsDir}/${fileName}`
              if (!files.has(savedPath)) {
                files.set(savedPath, `<binary:${fileName}>`)
                return {
                  markdownPath: toMarkdownRelativeImagePath(`assets/${fileName}`),
                  altText: nextStem,
                  savedPath
                }
              }
            }
            throw new Error('collision limit')
          }

          if (input.source.kind === 'clipboard') {
            const ext = getImageExtensionForMimeType(input.source.mimeType)
            if (!ext) {
              throw new Error(`지원하지 않는 이미지 형식입니다: ${input.source.mimeType}`)
            }
            const docName = baseNameOf(docPosix)
            const docStem = docName.replace(/\.[^.]+$/, '') || 'image'
            return saveAsset(`${docStem}-20260402-090507`, ext)
          }

          if (input.source.kind === 'fileBytes') {
            const base = baseNameOf(input.source.fileName)
            if (!isSupportedImageFile(base)) {
              throw new Error(`지원하지 않는 이미지 파일입니다: ${base}`)
            }
            const dot = base.lastIndexOf('.')
            return saveAsset(base.slice(0, dot), base.slice(dot).toLowerCase())
          }

          const candidate = normalizePosix(input.source.filePath)
          if (!isSupportedImageFile(candidate)) {
            throw new Error(`지원하지 않는 이미지 파일입니다: ${candidate}`)
          }
          if (isPathInsideRoot(activeRoot, candidate)) {
            const docParts = docDir.split('/').filter(Boolean)
            const targetParts = candidate.split('/').filter(Boolean)
            let common = 0
            while (
              common < docParts.length &&
              common < targetParts.length &&
              docParts[common].toLowerCase() === targetParts[common].toLowerCase()
            ) {
              common += 1
            }
            const relParts = [
              ...Array(docParts.length - common).fill('..'),
              ...targetParts.slice(common)
            ]
            const base = baseNameOf(candidate)
            const dot = base.lastIndexOf('.')
            return {
              markdownPath: toMarkdownRelativeImagePath(relParts.join('/')),
              altText: dot > 0 ? base.slice(0, dot) : base,
              savedPath: candidate
            }
          }
          const base = baseNameOf(candidate)
          const dot = base.lastIndexOf('.')
          return saveAsset(base.slice(0, dot), base.slice(dot).toLowerCase())
        },
        watch: (listener: (event: WorkspaceChangeEvent) => void) => {
          workspaceListeners.add(listener)
          session.watchActive = true
          session.watchCalls += 1
          return () => {
            workspaceListeners.delete(listener)
          }
        },
        unwatch: () => {
          session.watchActive = false
          session.unwatchCalls += 1
          workspaceListeners.clear()
        }
      } as unknown as WorkspaceFsService

      const hub = createSharedDocumentBufferHub({
        workspaceService,
        configService,
        logService,
        initialAutoSaveConfig: {
          autoSave: configState.autoSave,
          autoSaveDelayMs: configState.autoSaveDelayMs
        }
      })

      const queryAndSchemaHub = new WorkspaceQueryAndSchemaHub({
        bufferHub: hub,
        storage: {
          getWorkspaceRoot: () => activeRoot,
          onWorkspaceRootChanged: (listener) => {
            rootChangedListeners.add(listener)
            return () => {
              rootChangedListeners.delete(listener)
            }
          },
          async listWorkspaceFiles(options = {}) {
            return listSessionWorkspaceFiles(session, options)
          },
          async readTextFileForSearch(filePath, options = {}) {
            if (options.signal?.aborted) {
              return null
            }
            const text = files.get(normalizePosix(filePath))
            return text === undefined ? null : filterSearchableTextContent(text)
          },
          async readSchemaRaw(rootPath): Promise<SchemaRawReadResult> {
            const { schemaPath, invalidError } = inspectVirtualSchemaTarget(rootPath)
            if (invalidError) {
              return { kind: 'invalid-target', schemaPath, error: invalidError }
            }
            const rawText = files.get(schemaPath)
            if (rawText === undefined) {
              return { kind: 'missing', schemaPath }
            }
            return { kind: 'present', schemaPath, rawText }
          },
          async writeSchemaRaw(rootPath, serializedSchema) {
            const { schemaDir, schemaPath, invalidError } = inspectVirtualSchemaTarget(rootPath)
            if (invalidError) {
              throw new Error(invalidError)
            }
            dirs.add(schemaDir)
            files.set(schemaPath, serializedSchema)
            return { schemaPath }
          },
          watchSchema(_rootPath, onPossibleChange) {
            schemaWatchers.add(onPossibleChange)
            return () => {
              schemaWatchers.delete(onPossibleChange)
            }
          }
        }
      })

      const terminalService = createInMemoryTerminalService(() => activeRoot)

      const getSessionTargets = (): BufferWebContentsLike[] =>
        getLiveRenderers((handle) => handle.sessionId === sessionId)

      const ipcSession: MainIpcSession & { getTargets: () => BufferWebContentsLike[] } = {
        hub,
        queryAndSchemaHub,
        workspaceService,
        terminalService: terminalService.service,
        getTargets: getSessionTargets,
        resolveWindowId: (sender) => resolveWindowIdFromSender(sender),
        syncWindowTabs: (windowId, bufferKeys, options) =>
          coordinator.syncWindowTabs(windowId, bufferKeys, options),
        getWorkspaceRoot: () => activeRoot,
        onWorkspaceRootChanged: (listener) => {
          rootChangedListeners.add(listener)
          return () => {
            rootChangedListeners.delete(listener)
          }
        },
        isMainWindow: (sender) => coordinator.isMainWindow(resolveWindowIdFromSender(sender)),
        getMainWindowTarget: () =>
          getLiveRenderers(
            (handle) => handle.sessionId === sessionId && handle.role === 'main'
          )[0]
      }

      session = {
        sessionId,
        bufferHub: hub,
        hub,
        queryAndSchemaHub,
        workspaceService,
        terminalService,
        ipcSession,
        get activeRoot() {
          return activeRoot
        },
        set activeRoot(nextRoot: string | null) {
          activeRoot = nextRoot
        },
        workspaceListeners,
        rootChangedListeners,
        schemaWatchers,
        auxiliaryHandles: [],
        watchActive: false,
        watchCalls: 0,
        unwatchCalls: 0,
        auxWatchCalls: 0,
        auxUnwatchCalls: 0,
        getWorkspaceRoot: () => activeRoot,
        openWorkspace: async (resolvedRootPath) => {
          activeRoot = resolvedRootPath
          for (const listener of [...rootChangedListeners]) {
            await listener(resolvedRootPath)
          }
          return {
            rootPath: resolvedRootPath,
            name: getWorkspaceDisplayName(resolvedRootPath),
            entries: listDir(session, resolvedRootPath)
          }
        },
        cancelActiveWorkspaceScans: () => queryAndSchemaHub.cancelActiveScans(),
        dispose: () => {
          terminalService.dispose()
          queryAndSchemaHub.dispose()
          hub.dispose()
          workspaceListeners.clear()
          rootChangedListeners.clear()
          schemaWatchers.clear()
        }
      }

      allServicesById.set(sessionId, session)
      return session
    },
    createWindow: ({ sessionId, role, bounds, services: session, callbacks }) => {
      const windowId = nextWindowId++
      const defaultBounds: WindowBounds =
        role === 'main'
          ? (fsOptions.mainBounds ?? {
              x: 0,
              y: 0,
              width: MAIN_WINDOW_DEFAULT_WIDTH,
              height: MAIN_WINDOW_DEFAULT_HEIGHT
            })
          : {
              x: 40,
              y: 40,
              width: AUXILIARY_WINDOW_DEFAULT_WIDTH,
              height: AUXILIARY_WINDOW_DEFAULT_HEIGHT
            }
      const windowBounds: WindowBounds = { ...defaultBounds, ...bounds }
      let destroyed = false
      let minimized = false
      let focusCount = 0
      let restoreCount = 0

      const renderer = loopback.createRenderer({ id: windowId })
      renderersByWindowId.set(windowId, renderer)
      windowIdsBySender.set(renderer.sender, windowId)

      const api = createWikiApi(
        renderer.ipcRenderer,
        {
          getPathForFile: fsOptions.getPathForFile
        },
        `?${WINDOW_ROLE_QUERY_PARAM}=${role}`
      )

      const closeWindow = (): void => {
        if (destroyed) return
        destroyed = true
        renderer.destroy()
        callbacks.onClosed()
      }

      const handle: InMemoryWindowHandle = {
        windowId,
        sessionId,
        role,
        api,
        hub: session.hub,
        emitMenuCommand(command) {
          if (destroyed || role !== 'main') return
          renderer.sender.send(MENU_IPC_CHANNELS.command, command)
        },
        emitBeforeInput(input) {
          if (destroyed) return
          coordinator.handleBeforeInput(input)
        },
        requestClose: () => {
          if (destroyed) return
          if (callbacks.onCloseAttempt()) {
            closeWindow()
          }
        },
        getBounds: () => ({ ...windowBounds }),
        getMenuListenerCount: () => renderer.getListenerCount(MENU_IPC_CHANNELS.command),
        getFocusCount: () => focusCount,
        getRestoreCount: () => restoreCount,
        isMinimized: () => minimized,
        setMinimized: (nextMinimized) => {
          minimized = nextMinimized
        },
        isClosed: () => destroyed,
        getInitContext: () => coordinator.getWindowInitContext(windowId),
        destroy: closeWindow
      }

      handlesByWindowId.set(windowId, handle)
      if (role === 'main') {
        mainHandles.push(handle)
      } else {
        auxiliaryHandles.push(handle)
        session.auxiliaryHandles.push(handle)
      }

      return {
        windowId,
        getBounds: () => ({ ...windowBounds }),
        isDestroyed: () => destroyed,
        isMinimized: () => minimized,
        isFocused: () => false,
        restore: () => {
          if (minimized) {
            minimized = false
            restoreCount += 1
          }
        },
        focus: () => {
          if (!destroyed) {
            focusCount += 1
          }
        },
        close: closeWindow,
        sendCloseRequested: () => {
          renderer.sender.send(WINDOW_IPC_CHANNELS.closeRequested)
        },
        dispose: () => {
          renderer.destroy()
        }
      }
    }
  })

  const windowManagerHost: MainIpcWindowHost = {
    resolveSession: (sender) =>
      coordinator.resolveSessionForWindow(resolveWindowIdFromSender(sender))?.services.ipcSession,
    forEachSession: (visitor) => {
      coordinator.forEachSession((session) => visitor(session.services.ipcSession))
    },
    onSessionCreated: (listener) =>
      coordinator.onSessionCreated((session) => listener(session.services.ipcSession)),
    onSessionDisposed: (listener) =>
      coordinator.onSessionDisposed((session) => listener(session.services.ipcSession)),
    openWorkspaceInSession: (sender, rootPath) =>
      coordinator.openWorkspaceInSession(resolveWindowIdFromSender(sender), rootPath),
    openWorkspaceInNewWindow: (sender, rootPath) =>
      coordinator.openWorkspaceInNewWindow(resolveWindowIdFromSender(sender), rootPath),
    focusWorkspaceIfOpen: (sender, rootPath) =>
      coordinator.focusWorkspaceIfOpen(resolveWindowIdFromSender(sender), rootPath),
    onTabDragStateChanged: (listener) =>
      coordinator.onTabDragStateChanged((dragSession, targetWindowIds) => {
        listener(dragSession, mapWindowIdsToTargets(targetWindowIds))
      }),
    getWebContentsTargets: () => getLiveRenderers(),
    getMainWebContentsTargets: () => getLiveRenderers((handle) => handle.role === 'main'),
    getWorkspaceServiceForSender: (sender) =>
      coordinator.resolveSessionForWindow(resolveWindowIdFromSender(sender))?.services
        .workspaceService,
    isMainWebContents: (sender) => coordinator.isMainWindow(resolveWindowIdFromSender(sender)),
    getWindowInitContext: (sender) =>
      coordinator.getWindowInitContext(resolveWindowIdFromSender(sender)),
    detachTabToNewWindow: (sender, payload) =>
      coordinator.detachTabToNewWindow(resolveWindowIdFromSender(sender), payload),
    startTabDrag: (sender, input) =>
      coordinator.startTabDrag(resolveWindowIdFromSender(sender), input),
    updateTabDragOutcome: (sender, dragSessionId, outcome) =>
      coordinator.updateTabDragOutcome(resolveWindowIdFromSender(sender), dragSessionId, outcome),
    acceptTabDragDrop: (sender, input) =>
      coordinator.acceptTabDragDrop(resolveWindowIdFromSender(sender), input),
    endTabDrag: (sender, input) =>
      coordinator.endTabDrag(resolveWindowIdFromSender(sender), input),
    closeCurrentWindow: (sender) =>
      coordinator.closeCurrentWindow(resolveWindowIdFromSender(sender)),
    resolveCloseRequest: (sender, approved) =>
      coordinator.resolveCloseRequest(resolveWindowIdFromSender(sender), approved),
    setCloseFlushEnabled: (sender, enabled) =>
      coordinator.setCloseFlushEnabled(resolveWindowIdFromSender(sender), enabled)
  }

  const disposeMainIpc = registerMainIpc<InMemoryDiagramImage>({
    ipcMain: loopback.ipcMain,
    logService,
    configService,
    workspaceStateService,
    gitService,
    windowManager: windowManagerHost,
    updateService,
    clipboard: {
      writeText: (text) => {
        if (fsOptions.clipboard?.writeText) {
          return fsOptions.clipboard.writeText(text)
        }
        copiedTexts.push(text)
      },
      writeImage: async (image) => {
        if (fsOptions.diagram?.copyImage) {
          await fsOptions.diagram.copyImage(image.bytes)
        }
      }
    },
    shell: {
      openExternal: async () => {}
    },
    diagram: {
      createImageFromBuffer: (buffer) => ({
        isEmpty: () => false,
        bytes: new Uint8Array(buffer)
      }),
      showSaveDialog: fsOptions.diagram?.showSaveDialog ?? (async () => ({ canceled: true })),
      writeFile: fsOptions.diagram?.writeFile ?? (async () => {})
    },
    workspace: {
      selectDirectory: async () => selectedFolder
    },
    menu: {
      onQuit: vi.fn(),
      onCopyBugReport: vi.fn(),
      onOpenLogFolder: vi.fn(),
      onShowVersion: vi.fn(),
      onCheckForUpdates: vi.fn()
    }
  })

  const initialSession = coordinator.createSession()
  let defaultSessionId = initialSession.sessionId
  let latestDefaultServices = initialSession.services

  const ensureDefaultSessionId = (): number => {
    if (!coordinator.hasLiveSession(defaultSessionId)) {
      const nextSession = coordinator.createSession()
      defaultSessionId = nextSession.sessionId
      latestDefaultServices = nextSession.services
    }
    return defaultSessionId
  }

  const createWindow = (options: CreateInMemoryWindowOptions = {}): InMemoryWindowHandle => {
    const hosted = coordinator.joinSessionWindow(ensureDefaultSessionId(), {
      role: options.role ?? 'main',
      initialTabs: options.initialTabs,
      bounds: options.bounds
    })
    return handlesByWindowId.get(hosted.windowId)!
  }

  return {
    createWindow,
    getMainWindows: () => [...mainHandles],
    getAuxiliaryWindows: (mainWindowId?: number) => {
      if (mainWindowId === undefined) {
        return [...auxiliaryHandles]
      }
      const matched = mainHandles.find((win) => win.windowId === mainWindowId)
      const session = matched ? allServicesById.get(matched.sessionId) : undefined
      return session ? [...session.auxiliaryHandles] : []
    },
    getWatchState: () => ({
      active: latestDefaultServices.watchActive,
      watchCalls: latestDefaultServices.watchCalls,
      unwatchCalls: latestDefaultServices.unwatchCalls,
      auxWatchCalls: latestDefaultServices.auxWatchCalls,
      auxUnwatchCalls: latestDefaultServices.auxUnwatchCalls
    }),
    emitExternalChange(patch) {
      applyAndBroadcastConfig({ ...configState, ...patch, version: 1 })
    },
    emitWorkspaceChange(event) {
      const liveServices: InMemorySessionServices[] = []
      coordinator.forEachSession((session) => {
        liveServices.push(session.services)
      })
      if (liveServices.length === 1) {
        for (const listener of [...liveServices[0].workspaceListeners]) {
          listener(event)
        }
        notifySessionSchemaWatchers(liveServices[0])
        return
      }
      for (const session of liveServices) {
        if (session.activeRoot && isSameWorkspacePath(session.activeRoot, event.rootPath)) {
          for (const listener of [...session.workspaceListeners]) {
            listener(event)
          }
          notifySessionSchemaWatchers(session)
        }
      }
    },
    getListenerCount: () => {
      let total = 0
      for (const renderer of renderersByWindowId.values()) {
        total += renderer.getListenerCount(CONFIG_IPC_CHANNELS.changed)
      }
      return total
    },
    getFilesSnapshot: () => new Map(files),
    getFileEncoding: (filePath) => fileEncodings.get(normalizePosix(filePath)) ?? DEFAULT_TEXT_ENCODING,
    readDirCalls,
    copiedTexts,
    emitTerminalData(sessionId, data) {
      dispatchTerminalEvent(sessionId, (service) => service.emitData({ sessionId, data }))
    },
    emitTerminalExit(sessionId, exitCode, signal) {
      dispatchTerminalEvent(sessionId, (service) => service.emitExit({ sessionId, exitCode, signal }))
    },
    emitUpdateStatus(status) {
      currentUpdateStatus = status
      for (const listener of [...updateListeners]) {
        listener(status)
      }
    },
    getTerminalSessions: () => [...terminalSessions.values()],
    getTerminalClosedIds: () => [...terminalClosedIds],
    getTerminalWrites: () => [...terminalWrites],
    getTerminalResizes: () => [...terminalResizes],
    get hub() {
      return latestDefaultServices.hub
    },
    dispose() {
      disposeMainIpc()
      coordinator.dispose()
      loopback.dispose()
      handlesByWindowId.clear()
      renderersByWindowId.clear()
      allServicesById.clear()
      configListeners.clear()
      updateListeners.clear()
      terminalServices.clear()
    }
  }
}

export function createInMemoryWikiApi(
  initialOverrides: Partial<AppConfig> = {},
  fsOptions: VirtualFsOptions = {}
): {
  api: WikiApi
  emitExternalChange: (patch: Partial<AppConfig>) => void
  emitWorkspaceChange: (event: WorkspaceChangeEvent) => void
  emitMenuCommand: (command: AppMenuCommand) => void
  getListenerCount: () => number
  getMenuListenerCount: () => number
  getFilesSnapshot: () => Map<string, string>
  getFileEncoding: (filePath: string) => TextEncoding
  readDirCalls: string[]
  copiedTexts: string[]
  emitTerminalData: (sessionId: string, data: string) => void
  emitTerminalExit: (sessionId: string, exitCode: number | null, signal?: number) => void
  emitUpdateStatus: (status: AppUpdateStatus) => void
  getTerminalSessions: () => TerminalSessionInfo[]
  getTerminalClosedIds: () => string[]
  getTerminalWrites: () => Array<{ sessionId: string; data: string }>
  getTerminalResizes: () => Array<{ sessionId: string; cols: number; rows: number }>
  dispose: () => void
} {
  const harness = createMultiWindowWikiHarness(initialOverrides, fsOptions)
  const primaryWindow = harness.createWindow()

  return {
    api: primaryWindow.api,
    emitExternalChange: harness.emitExternalChange,
    emitWorkspaceChange: harness.emitWorkspaceChange,
    emitMenuCommand: primaryWindow.emitMenuCommand,
    getListenerCount: harness.getListenerCount,
    getMenuListenerCount: primaryWindow.getMenuListenerCount,
    getFilesSnapshot: harness.getFilesSnapshot,
    getFileEncoding: harness.getFileEncoding,
    readDirCalls: harness.readDirCalls,
    copiedTexts: harness.copiedTexts,
    emitTerminalData: harness.emitTerminalData,
    emitTerminalExit: harness.emitTerminalExit,
    emitUpdateStatus: harness.emitUpdateStatus,
    getTerminalSessions: harness.getTerminalSessions,
    getTerminalClosedIds: harness.getTerminalClosedIds,
    getTerminalWrites: harness.getTerminalWrites,
    getTerminalResizes: harness.getTerminalResizes,
    dispose: harness.dispose
  }
}
