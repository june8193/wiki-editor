import type { DocumentBufferStore } from '@shared/documentBufferStore'
import { toErrorMessage } from '@shared/errors'
import type {
  DocumentJumpHighlightTarget,
  DocumentSearchJumpRequest,
  SearchMatchOptions,
  WorkspaceSearchFileResult,
  WorkspaceSearchLineMatch
} from '@shared/search'
import type { GitDiffRequest, GitDiffViewMode } from '@shared/git'
import type {
  CodeSourceScope,
  DocumentSymbolItem,
  GitBlobSnapshotRequest,
  SymbolCandidateMatch,
  SymbolQueryRequest
} from '@shared/symbol'
import { getWorkspacePathKey, joinWorkspacePath, type WorkspaceEntry } from '@shared/workspace'
import type { DiffJumpRequest, GitDiffContentState } from '../components/GitDiffViewer'
import {
  formatReferenceMatchKey,
  IDLE_REFERENCES_STATE,
  type ReferencesSearchState
} from '../components/ReferencesSection'
import type { SnapshotContentState } from '../components/SnapshotViewer'
import type { SymbolNotFoundTooltipState } from '../components/SymbolCandidatePopover'
import type { SymbolContextMenuViewState } from '../components/SymbolContextMenu'
import { isImageDocument, isMarkdownDocument } from '../editor/editorModes'
import { resolveMarkdownLinkTarget } from '../editor/MarkdownLinkNavigation'
import { findMarkdownHeadingBySlug, type MarkdownHeading } from '../editor/MarkdownTocEngine'
import type {
  OutlineActiveHeadingReport,
  OutlineContextTarget,
  OutlineScrollRequest
} from '../editor/outlineScrollSpy'
import type { PreviewJumpHighlightQuery } from '../editor/previewSearchHighlight'
import type { RawJumpHighlightRequest } from '../editor/rawSearchHighlight'
import type { SymbolNavigateRequest } from '../editor/symbolHoverDom'
import {
  normalizeRepoPath,
  resolveDiffLineScope,
  resolveSymbolDefinitions,
  resolveSymbolReferences
} from '../editor/symbolNavigation'
import { loadDiffLanguageParser } from '../utils/diffSyntaxHighlight'
import { formatGitDiffTabKey } from '../utils/gitFilePresentation'
import { parseUnifiedDiff } from '../utils/unifiedDiff'
import {
  type DiffTabItem,
  type EditorMode,
  formatGitSnapshotTabKey,
  getPaneActiveTab,
  type OpenSnapshotTabOptions,
  type PaneId,
  type PaneTabStore,
  type PaneTabTransition,
  type SnapshotTabItem
} from './PaneTabStore'
import type { OpenedWorkspaceDocument } from './RendererBufferSyncClient'

export interface PaneDiffJumpRequest extends DiffJumpRequest {
  paneId: PaneId
  tabId: string
}

export interface PaneSnapshotJumpRequest {
  paneId: PaneId
  tabId: string
  lineNumber: number
  columnStart: number
  columnEnd: number
  nonce: number
}

export type PaneNavigationEntry =
  | {
      kind: 'document'
      tabId: string
      bufferKey: string
      filePath: string
      lineNumber: number
      columnStart: number
      columnEnd: number
    }
  | {
      kind: 'diff'
      tabId: string
      request: GitDiffRequest
      viewMode: GitDiffViewMode
      workspaceRootPath?: string
      lineNumber: number
      side: 'old' | 'new'
    }
  | {
      kind: 'snapshot'
      tabId: string
      request: GitBlobSnapshotRequest
      workspaceRootPath?: string
      lineNumber: number
      columnStart: number
      columnEnd: number
    }

export interface PaneHistoryAvailability {
  canGoBack: boolean
  canGoForward: boolean
}

export interface SymbolNavigationTargetContext {
  paneId: PaneId
  originEntry: PaneNavigationEntry
  scope: CodeSourceScope
  stashHash?: string
  pinned: boolean
  diffTabId?: string
  diffSide?: 'old' | 'new'
  isInCurrentDiffHunk?: (repoRelativePath: string, lineNumber: number) => boolean
}

export interface SymbolCandidatePopoverState {
  x: number
  y: number
  symbolName: string
  candidates: readonly SymbolCandidateMatch[]
  context: SymbolNavigationTargetContext
}

export type { SymbolNotFoundTooltipState }

export interface SymbolPaletteScopeInfo {
  scope: CodeSourceScope
  scopeLabel: string
  stashHash?: string
  currentFilePath: string
  changedFilePaths?: ReadonlySet<string>
  diffTabId?: string
  diffSide?: 'old' | 'new'
  isInCurrentDiffHunk?: (repoRelativePath: string, lineNumber: number) => boolean
  workspaceRootPath: string | null
}

export interface PaneNavigationRuntimeContext {
  workspaceRootPath?: string | null
  diffsByKey?: Record<string, GitDiffContentState>
  snapshotsByKey?: Record<string, SnapshotContentState>
  openSnapshotTab?: (
    request: GitBlobSnapshotRequest,
    options?: OpenSnapshotTabOptions
  ) => SnapshotTabItem
  getActiveDiffChangedFiles?: (request: GitDiffRequest) => ReadonlySet<string> | undefined
  onRevealReferencesSection?: () => void
}

export interface CapturePaneEntryOptions {
  tabId?: string
  lineNumber?: number
  columnStart?: number
  columnEnd?: number
  side?: 'old' | 'new'
  workspaceRootPath?: string | null
  fallbackOrigin?: PaneNavigationEntry | null
}

export type PaneJumpTarget =
  | {
      kind: 'outline'
      paneId: PaneId
      tabId: string
      request: OutlineScrollRequest
    }
  | {
      kind: 'document-search'
      paneId: PaneId
      tabId: string
      request: DocumentSearchJumpRequest
    }
  | {
      kind: 'diff'
      paneId: PaneId
      tabId: string
      request: PaneDiffJumpRequest
    }
  | {
      kind: 'snapshot'
      paneId: PaneId
      tabId: string
      request: PaneSnapshotJumpRequest
    }

export interface PaneNavigationSnapshot {
  jumpTargetByPane: Record<PaneId, PaneJumpTarget | null>
  activeHeadingIndex: number | null
  historyByPane: Record<PaneId, PaneHistoryAvailability>
  candidatePopover: SymbolCandidatePopoverState | null
  notFoundTooltip: SymbolNotFoundTooltipState | null
  contextMenu: SymbolContextMenuViewState | null
  referencesState: ReferencesSearchState
}

export interface DocumentJumpHighlights {
  rawJumpHighlight: RawJumpHighlightRequest | null
  wysiwygJumpHighlight: DocumentJumpHighlightTarget | null
  previewJumpHighlight: PreviewJumpHighlightQuery | null
}

export interface PaneNavigationCoordinatorOptions {
  tabStore: PaneTabStore
  bufferStore: DocumentBufferStore
  openWorkspaceFile: (
    target: WorkspaceEntry | string,
    targetPaneId?: PaneId,
    explicitName?: string,
    isCancelled?: () => boolean
  ) => Promise<OpenedWorkspaceDocument | null>
  searchSymbols?: (request: SymbolQueryRequest) => Promise<SymbolCandidateMatch[]>
  readWorkspaceFile?: (absolutePath: string) => Promise<string>
  readGitBlobSnapshot?: (
    rootPath: string,
    request: GitBlobSnapshotRequest
  ) => Promise<{ content: string; isBinary: boolean }>
  getParserForPath?: (filePath: string) => ReturnType<typeof loadDiffLanguageParser>
  openExternalUrl?: (url: string) => Promise<boolean>
  reportErrorBanner?: (message: string | null, error?: unknown) => void
}

interface NavigationTargetBase {
  paneId: PaneId
  tabId: string
  bufferKey: string
  mode: EditorMode
  content: string
}

interface InFlightJumpRecord {
  seq: number
  targetBufferKey: string
}

type InternalPaneJumpRecord =
  | (NavigationTargetBase & {
      kind: 'outline'
      target: Extract<PaneJumpTarget, { kind: 'outline' }>
    })
  | (NavigationTargetBase & {
      kind: 'document-search'
      target: Extract<PaneJumpTarget, { kind: 'document-search' }>
    })
  | {
      kind: 'diff'
      paneId: PaneId
      tabId: string
      target: Extract<PaneJumpTarget, { kind: 'diff' }>
    }
  | {
      kind: 'snapshot'
      paneId: PaneId
      tabId: string
      target: Extract<PaneJumpTarget, { kind: 'snapshot' }>
    }

interface ActiveOutlineHeadingState {
  context: OutlineContextTarget
  index: number | null
}

interface PinnedOutlineHeadingState {
  context: OutlineContextTarget
  content: string
  index: number
}

interface SymbolContextMenuInternalState {
  view: SymbolContextMenuViewState
  paneId: PaneId
  tabId: string
  request: SymbolNavigateRequest
}

interface ResolvedSymbolRequestContext {
  rootPath: string
  originPath: string
  originContent: string | undefined
  scope: CodeSourceScope
  stashHash: string | undefined
  activeDiffChangedFiles: ReadonlySet<string> | undefined
  isInCurrentDiffHunk: ((repoRelativePath: string, lineNumber: number) => boolean) | undefined
  diffTabId?: string
  diffSide?: 'old' | 'new'
  context: SymbolNavigationTargetContext
}

type ActiveReferencesContext = SymbolNavigationTargetContext & { rootPath: string }

function toRepoRelativePath(absoluteOrRelativePath: string, workspaceRootPath: string): string {
  const normPath = absoluteOrRelativePath.replace(/\\/g, '/')
  const normRoot = workspaceRootPath.replace(/\\/g, '/').replace(/\/+$/, '')
  if (normPath.toLowerCase().startsWith(`${normRoot.toLowerCase()}/`)) {
    return normPath.slice(normRoot.length + 1)
  }
  return normPath.replace(/^\/+/, '')
}

function formatScopeLabel(scope: CodeSourceScope): string {
  return scope.kind === 'working-tree' ? '워킹트리' : scope.displayRef
}

function buildHunkLineChecker(
  rawPatch: string,
  targetPath: string,
  side: 'old' | 'new'
): (repoRelativePath: string, lineNumber: number) => boolean {
  const parsed = parseUnifiedDiff(rawPatch)
  const hunkLineSet = new Set<number>()
  for (const hunk of parsed.hunks) {
    for (const line of hunk.lines) {
      const ln = side === 'old' ? line.oldLineNumber : line.newLineNumber
      if (ln !== null && line.type !== 'context') {
        hunkLineSet.add(ln)
      }
    }
  }
  return (repoRelativePath: string, lineNumber: number): boolean =>
    repoRelativePath === targetPath && hunkLineSet.has(lineNumber)
}

const MAX_PANE_HISTORY_ENTRIES = 50

const EMPTY_HISTORY_AVAILABILITY: PaneHistoryAvailability = {
  canGoBack: false,
  canGoForward: false
}

function getLineColumnFromOffset(
  content: string,
  offset: number
): { lineNumber: number; column: number } {
  const clamped = Math.max(0, Math.min(offset, content.length))
  let lineNumber = 1
  let lastLineStart = 0
  for (let i = 0; i < clamped; i += 1) {
    if (content.charCodeAt(i) === 10) {
      lineNumber += 1
      lastLineStart = i + 1
    }
  }
  return { lineNumber, column: clamped - lastLineStart }
}

const EMPTY_JUMP_HIGHLIGHTS: DocumentJumpHighlights = {
  rawJumpHighlight: null,
  wysiwygJumpHighlight: null,
  previewJumpHighlight: null
}

function isSameOutlineContext(
  a: OutlineContextTarget | null,
  b: OutlineContextTarget | null
): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return a.paneId === b.paneId && a.tabId === b.tabId && a.mode === b.mode
}

function isPinValidForContext(
  pin: PinnedOutlineHeadingState | null,
  activeContext: OutlineContextTarget | null,
  bufferContent: string
): pin is PinnedOutlineHeadingState {
  return (
    pin !== null &&
    activeContext !== null &&
    isSameOutlineContext(pin.context, activeContext) &&
    pin.content === bufferContent
  )
}

function isSpyValidForContext(
  spy: ActiveOutlineHeadingState | null,
  activeContext: OutlineContextTarget | null
): spy is ActiveOutlineHeadingState {
  return spy !== null && activeContext !== null && isSameOutlineContext(spy.context, activeContext)
}

function toJumpTarget(jump: DocumentSearchJumpRequest): DocumentJumpHighlightTarget {
  return {
    query: jump.query,
    options: jump.options,
    lineNumber: jump.lineNumber,
    columnStart: jump.columnStart,
    columnEnd: jump.columnEnd,
    nonce: jump.nonce
  }
}

/**
 * Computes mode-specific jump highlight payloads from a single jump request.
 * In Split mode, Preview suppresses its own scroll so Raw drives line-synced scrolling.
 */
export function resolveDocumentJumpHighlights(
  searchJumpRequest: DocumentSearchJumpRequest | null,
  tabId: string,
  effectiveMode: EditorMode,
  isImage: boolean
): DocumentJumpHighlights {
  if (isImage || !searchJumpRequest || searchJumpRequest.tabId !== tabId) {
    return EMPTY_JUMP_HIGHLIGHTS
  }

  return {
    rawJumpHighlight:
      effectiveMode === 'raw' || effectiveMode === 'split'
        ? {
            lineNumber: searchJumpRequest.lineNumber,
            columnStart: searchJumpRequest.columnStart,
            columnEnd: searchJumpRequest.columnEnd,
            nonce: searchJumpRequest.nonce
          }
        : null,
    wysiwygJumpHighlight: effectiveMode === 'wysiwyg' ? toJumpTarget(searchJumpRequest) : null,
    previewJumpHighlight:
      effectiveMode === 'preview' || effectiveMode === 'split'
        ? {
            ...toJumpTarget(searchJumpRequest),
            suppressScroll: effectiveMode === 'split'
          }
        : null
  }
}

/**
 * Coordinates ephemeral per-pane navigation state (Search Panel jumps and Document Outline
 * scroll-spy / click-to-scroll), subscribing directly to `PaneTabStore` transitions and
 * `DocumentBufferStore` edits so pending requests auto-invalidate in one place.
 */
export class PaneNavigationCoordinator {
  private readonly tabStore: PaneTabStore
  private readonly bufferStore: DocumentBufferStore
  private readonly openWorkspaceFileFn: PaneNavigationCoordinatorOptions['openWorkspaceFile']
  private readonly searchSymbolsFn?: PaneNavigationCoordinatorOptions['searchSymbols']
  private readonly readWorkspaceFileFn?: PaneNavigationCoordinatorOptions['readWorkspaceFile']
  private readonly readGitBlobSnapshotFn?: PaneNavigationCoordinatorOptions['readGitBlobSnapshot']
  private readonly getParserForPathFn: (
    filePath: string
  ) => ReturnType<typeof loadDiffLanguageParser>
  private readonly openExternalUrlFn?: PaneNavigationCoordinatorOptions['openExternalUrl']
  private readonly reportErrorBannerFn?: PaneNavigationCoordinatorOptions['reportErrorBanner']

  private readonly listeners = new Set<() => void>()
  private readonly unsubscribes: Array<() => void> = []
  private disposed = false

  private runtimeContext: PaneNavigationRuntimeContext = {}

  private searchJumpSeq = 0
  private inFlightJump: InFlightJumpRecord | null = null
  private outlineScrollSeq = 0
  private diffJumpSeq = 0
  private snapshotJumpSeq = 0
  private activeJumpTargetByPane: Record<PaneId, InternalPaneJumpRecord | null> = {
    primary: null,
    secondary: null
  }
  private spyOutlineHeading: ActiveOutlineHeadingState | null = null
  private pinnedOutlineHeading: PinnedOutlineHeadingState | null = null
  private latestSpyByPane: Partial<Record<PaneId, ActiveOutlineHeadingState>> = {}
  private backStackByPane: Record<PaneId, PaneNavigationEntry[]> = {
    primary: [],
    secondary: []
  }
  private forwardStackByPane: Record<PaneId, PaneNavigationEntry[]> = {
    primary: [],
    secondary: []
  }
  private lastLocationByTabId = new Map<string, { lineNumber: number; side?: 'old' | 'new' }>()

  private symbolNavSeq = 0
  private referencesSeq = 0
  private linkNavigationSeq = 0
  private activeReferencesContext: ActiveReferencesContext | null = null
  private candidatePopoverState: SymbolCandidatePopoverState | null = null
  private notFoundTooltipState: SymbolNotFoundTooltipState | null = null
  private contextMenuState: SymbolContextMenuInternalState | null = null
  private referencesSearchState: ReferencesSearchState = IDLE_REFERENCES_STATE

  private cachedSnapshot: PaneNavigationSnapshot

  constructor(options: PaneNavigationCoordinatorOptions) {
    this.tabStore = options.tabStore
    this.bufferStore = options.bufferStore
    this.openWorkspaceFileFn = options.openWorkspaceFile
    this.searchSymbolsFn = options.searchSymbols
    this.readWorkspaceFileFn = options.readWorkspaceFile
    this.readGitBlobSnapshotFn = options.readGitBlobSnapshot
    this.getParserForPathFn = options.getParserForPath ?? loadDiffLanguageParser
    this.openExternalUrlFn = options.openExternalUrl
    this.reportErrorBannerFn = options.reportErrorBanner

    this.cachedSnapshot = {
      jumpTargetByPane: {
        primary: null,
        secondary: null
      },
      activeHeadingIndex: null,
      historyByPane: {
        primary: EMPTY_HISTORY_AVAILABILITY,
        secondary: EMPTY_HISTORY_AVAILABILITY
      },
      candidatePopover: null,
      notFoundTooltip: null,
      contextMenu: null,
      referencesState: IDLE_REFERENCES_STATE
    }

    this.unsubscribes.push(
      this.tabStore.subscribeTransitions(this.handleTabTransition),
      this.tabStore.subscribe(this.handleLayoutUpdate),
      this.bufferStore.subscribe(this.handleBufferUpdate)
    )
  }

  setRuntimeContext = (context: PaneNavigationRuntimeContext): void => {
    this.runtimeContext = { ...this.runtimeContext, ...context }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot = (): PaneNavigationSnapshot => this.cachedSnapshot

  private clearTransientState(): void {
    this.searchJumpSeq += 1
    this.symbolNavSeq += 1
    this.referencesSeq += 1
    this.linkNavigationSeq += 1
    this.inFlightJump = null
    this.activeJumpTargetByPane = { primary: null, secondary: null }
    this.activeReferencesContext = null
    this.candidatePopoverState = null
    this.notFoundTooltipState = null
    this.contextMenuState = null
    this.referencesSearchState = IDLE_REFERENCES_STATE
  }

  dispose = (): void => {
    if (this.disposed) return
    this.disposed = true
    this.clearTransientState()
    for (const unsub of this.unsubscribes) {
      unsub()
    }
    this.unsubscribes.length = 0
    this.listeners.clear()
  }

  resetForWorkspaceSwitch = (): void => {
    this.clearTransientState()
    this.spyOutlineHeading = null
    this.pinnedOutlineHeading = null
    this.latestSpyByPane = {}
    this.backStackByPane = { primary: [], secondary: [] }
    this.forwardStackByPane = { primary: [], secondary: [] }
    this.lastLocationByTabId.clear()
    this.syncSnapshot()
  }

  openSearchLineMatch = async (
    file: Pick<WorkspaceSearchFileResult, 'path' | 'name'>,
    line: WorkspaceSearchLineMatch,
    query: string,
    options: SearchMatchOptions
  ): Promise<void> => {
    const firstSpan = line.matches[0]
    const columnStart = firstSpan ? line.lineOffset + firstSpan.start : 0
    const columnEnd = firstSpan ? line.lineOffset + firstSpan.end : 0

    await this.openFileWithJump({
      filePath: file.path,
      explicitName: file.name,
      lineNumber: line.lineNumber,
      columnStart,
      columnEnd,
      query,
      options
    })
  }

  /**
   * Opens a workspace file in the active pane and optionally jumps to a 1-based line/column.
   */
  openFileAtLine = async (
    filePath: string,
    lineNumber?: number,
    column?: number
  ): Promise<void> => {
    if (lineNumber === undefined) {
      await this.openWorkspaceFileFn(filePath)
      return
    }
    const columnOffset = column && column >= 1 ? column - 1 : 0
    await this.openFileWithJump({
      filePath,
      lineNumber,
      columnStart: columnOffset,
      columnEnd: columnOffset,
      query: '',
      options: { caseSensitive: false, wholeWord: false, useRegex: false }
    })
  }

  private openFileWithJump = async ({
    filePath,
    targetPaneId,
    explicitName,
    lineNumber,
    columnStart,
    columnEnd,
    query,
    options
  }: {
    filePath: string
    targetPaneId?: PaneId
    explicitName?: string
    lineNumber: number
    columnStart: number
    columnEnd: number
    query: string
    options: SearchMatchOptions
  }): Promise<void> => {
    const jumpSeq = ++this.searchJumpSeq
    const targetBufferKey = getWorkspacePathKey(filePath)
    const resolvedPaneId = targetPaneId ?? this.tabStore.getSnapshot().activePaneId
    this.inFlightJump = { seq: jumpSeq, targetBufferKey }
    this.activeJumpTargetByPane[resolvedPaneId] = null
    this.syncSnapshot()

    const isCancelled = (): boolean => this.disposed || this.searchJumpSeq !== jumpSeq

    const opened = await this.openWorkspaceFileFn(
      filePath,
      targetPaneId,
      explicitName,
      isCancelled
    )
    if (this.inFlightJump?.seq === jumpSeq) {
      this.inFlightJump = null
    }
    if (!opened || isCancelled()) {
      return
    }

    const buffer = this.bufferStore.getBuffer(opened.tab.bufferKey)
    if (!buffer || isImageDocument(buffer)) {
      return
    }

    this.setDocumentSearchJumpTarget({
      paneId: opened.paneId,
      tabId: opened.tab.id,
      bufferKey: opened.tab.bufferKey,
      mode: opened.tab.mode,
      content: buffer.content,
      lineNumber,
      columnStart,
      columnEnd,
      query,
      options,
      nonce: jumpSeq
    })
  }

  dispatchOutlineHeadingScroll = (
    context: OutlineContextTarget,
    content: string,
    heading: MarkdownHeading,
    index: number
  ): void => {
    this.outlineScrollSeq += 1
    const tab = this.tabStore.getTab(context.paneId, context.tabId)
    const bufferKey = tab?.kind === 'document' ? tab.bufferKey : ''
    const request: OutlineScrollRequest = {
      ...context,
      line: heading.line,
      slug: heading.slug,
      index,
      nonce: this.outlineScrollSeq
    }
    this.activeJumpTargetByPane[context.paneId] = {
      kind: 'outline',
      paneId: context.paneId,
      tabId: context.tabId,
      bufferKey,
      mode: context.mode,
      content,
      target: {
        kind: 'outline',
        paneId: context.paneId,
        tabId: context.tabId,
        request
      }
    }
    this.pinnedOutlineHeading = {
      context,
      content,
      index
    }
    this.syncSnapshot()
  }

  selectOutlineHeading = (heading: MarkdownHeading, index: number): void => {
    const active = this.resolveActiveOutlineContext()
    if (!active.context) return
    this.dispatchOutlineHeadingScroll(active.context, active.bufferContent, heading, index)
  }

  recordNavigationOrigin = (paneId: PaneId, entry: PaneNavigationEntry): void => {
    this.lastLocationByTabId.set(entry.tabId, {
      lineNumber: entry.lineNumber,
      ...(entry.kind === 'diff' ? { side: entry.side } : {})
    })
    const stack = this.backStackByPane[paneId]
    stack.push(entry)
    if (stack.length > MAX_PANE_HISTORY_ENTRIES) {
      stack.splice(0, stack.length - MAX_PANE_HISTORY_ENTRIES)
    }
    this.forwardStackByPane[paneId] = []
    this.syncSnapshot()
  }

  captureCurrentPaneEntry = (
    paneId: PaneId,
    options?: CapturePaneEntryOptions
  ): PaneNavigationEntry | null => {
    const layout = this.tabStore.getSnapshot()
    const pane = layout.panes[paneId]
    const targetTab = options?.tabId
      ? pane.tabs.find((item) => item.id === options.tabId)
      : getPaneActiveTab(pane)
    if (!targetTab) return options?.fallbackOrigin ?? null

    if (
      options?.fallbackOrigin &&
      options.fallbackOrigin.tabId === targetTab.id &&
      options.lineNumber === undefined
    ) {
      return options.fallbackOrigin
    }

    const fallbackRoot = options?.workspaceRootPath ?? this.runtimeContext.workspaceRootPath ?? undefined

    if (targetTab.kind === 'diff') {
      const remembered = this.lastLocationByTabId.get(targetTab.id)
      const activeRecord = this.activeJumpTargetByPane[paneId]
      const activeJump =
        activeRecord?.kind === 'diff' && activeRecord.tabId === targetTab.id
          ? activeRecord.target.request
          : null
      return {
        kind: 'diff',
        tabId: targetTab.id,
        request: targetTab.diff.request,
        viewMode: targetTab.diff.viewMode,
        workspaceRootPath: targetTab.diff.workspaceRootPath ?? fallbackRoot,
        lineNumber: options?.lineNumber ?? activeJump?.lineNumber ?? remembered?.lineNumber ?? 1,
        side: options?.side ?? activeJump?.side ?? remembered?.side ?? 'new'
      }
    }
    if (targetTab.kind === 'snapshot') {
      const remembered = this.lastLocationByTabId.get(targetTab.id)
      const activeRecord = this.activeJumpTargetByPane[paneId]
      const activeJump =
        activeRecord?.kind === 'snapshot' && activeRecord.tabId === targetTab.id
          ? activeRecord.target.request
          : null
      return {
        kind: 'snapshot',
        tabId: targetTab.id,
        request: targetTab.snapshot.request,
        workspaceRootPath: targetTab.snapshot.workspaceRootPath ?? fallbackRoot,
        lineNumber: options?.lineNumber ?? activeJump?.lineNumber ?? remembered?.lineNumber ?? 1,
        columnStart: options?.columnStart ?? activeJump?.columnStart ?? 0,
        columnEnd: options?.columnEnd ?? activeJump?.columnEnd ?? 0
      }
    }
    const buffer = this.bufferStore.getBuffer(targetTab.bufferKey)
    if (!buffer || isImageDocument(buffer)) return options?.fallbackOrigin ?? null
    if (options?.lineNumber !== undefined) {
      return {
        kind: 'document',
        tabId: targetTab.id,
        bufferKey: targetTab.bufferKey,
        filePath: buffer.path,
        lineNumber: options.lineNumber,
        columnStart: options.columnStart ?? 0,
        columnEnd: options.columnEnd ?? 0
      }
    }
    const { lineNumber, column } = getLineColumnFromOffset(
      buffer.content,
      targetTab.cursor.selectionStart
    )
    return {
      kind: 'document',
      tabId: targetTab.id,
      bufferKey: targetTab.bufferKey,
      filePath: buffer.path,
      lineNumber,
      columnStart: column,
      columnEnd: column
    }
  }

  private stepNavigationHistory = async (
    paneId: PaneId,
    sourceStack: PaneNavigationEntry[],
    targetStack: PaneNavigationEntry[],
    currentEntryOverride?: PaneNavigationEntry | null
  ): Promise<boolean> => {
    const target = sourceStack.pop()
    if (!target) {
      return false
    }
    const currentEntry =
      currentEntryOverride !== undefined
        ? currentEntryOverride
        : this.captureCurrentPaneEntry(paneId)
    if (currentEntry) {
      targetStack.push(currentEntry)
      if (targetStack.length > MAX_PANE_HISTORY_ENTRIES) {
        targetStack.splice(0, targetStack.length - MAX_PANE_HISTORY_ENTRIES)
      }
    }
    await this.restoreNavigationEntry(paneId, target)
    this.syncSnapshot()
    return true
  }

  goBack = (
    paneId: PaneId,
    currentEntryOverride?: PaneNavigationEntry | null
  ): Promise<boolean> =>
    this.stepNavigationHistory(
      paneId,
      this.backStackByPane[paneId],
      this.forwardStackByPane[paneId],
      currentEntryOverride
    )

  goForward = (
    paneId: PaneId,
    currentEntryOverride?: PaneNavigationEntry | null
  ): Promise<boolean> =>
    this.stepNavigationHistory(
      paneId,
      this.forwardStackByPane[paneId],
      this.backStackByPane[paneId],
      currentEntryOverride
    )

  private restoreNavigationEntry = async (
    paneId: PaneId,
    entry: PaneNavigationEntry
  ): Promise<void> => {
    const pane = this.tabStore.getSnapshot().panes[paneId]
    if (entry.kind === 'diff') {
      const existing = pane.tabs.find((tab) => tab.kind === 'diff' && tab.id === entry.tabId)
      const tab = existing
        ? existing
        : this.tabStore.openDiffTab(entry.request, {
            paneId,
            viewMode: entry.viewMode,
            workspaceRootPath: entry.workspaceRootPath
          })
      if (existing) {
        this.tabStore.activateTab(paneId, existing.id)
      }
      this.jumpToDiffLine(paneId, tab.id, entry.lineNumber, entry.side)
      return
    }

    if (entry.kind === 'snapshot') {
      const existing = pane.tabs.find((tab) => tab.kind === 'snapshot' && tab.id === entry.tabId)
      const tab = existing
        ? existing
        : this.tabStore.openSnapshotTab(entry.request, {
            paneId,
            workspaceRootPath: entry.workspaceRootPath
          })
      if (existing) {
        this.tabStore.activateTab(paneId, existing.id)
      }
      this.jumpToSnapshotLine(
        paneId,
        tab.id,
        entry.lineNumber,
        entry.columnStart,
        entry.columnEnd
      )
      return
    }

    const existingDoc = pane.tabs.find(
      (tab) =>
        tab.kind === 'document' && (tab.id === entry.tabId || tab.bufferKey === entry.bufferKey)
    )
    if (existingDoc && existingDoc.kind === 'document') {
      this.tabStore.activateTab(paneId, existingDoc.id)
      const buffer = this.bufferStore.getBuffer(existingDoc.bufferKey)
      if (buffer && !isImageDocument(buffer)) {
        this.dispatchDocumentJump(
          paneId,
          existingDoc.id,
          existingDoc.bufferKey,
          existingDoc.mode,
          buffer.content,
          entry.lineNumber,
          entry.columnStart,
          entry.columnEnd
        )
        return
      }
    }

    await this.openFileWithJump({
      filePath: entry.filePath,
      targetPaneId: paneId,
      lineNumber: entry.lineNumber,
      columnStart: entry.columnStart,
      columnEnd: entry.columnEnd,
      query: '',
      options: { caseSensitive: false, wholeWord: false, useRegex: false }
    })
  }

  jumpToDiffLine = (
    paneId: PaneId,
    tabId: string,
    lineNumber: number,
    side: 'old' | 'new' = 'new'
  ): void => {
    this.lastLocationByTabId.set(tabId, { lineNumber, side })
    this.diffJumpSeq += 1
    const request: PaneDiffJumpRequest = {
      paneId,
      tabId,
      lineNumber,
      side,
      nonce: this.diffJumpSeq
    }
    this.activeJumpTargetByPane[paneId] = {
      kind: 'diff',
      paneId,
      tabId,
      target: {
        kind: 'diff',
        paneId,
        tabId,
        request
      }
    }
    this.syncSnapshot()
  }

  jumpToSnapshotLine = (
    paneId: PaneId,
    tabId: string,
    lineNumber: number,
    columnStart = 0,
    columnEnd = 0
  ): void => {
    this.lastLocationByTabId.set(tabId, { lineNumber })
    this.snapshotJumpSeq += 1
    const request: PaneSnapshotJumpRequest = {
      paneId,
      tabId,
      lineNumber,
      columnStart,
      columnEnd,
      nonce: this.snapshotJumpSeq
    }
    this.activeJumpTargetByPane[paneId] = {
      kind: 'snapshot',
      paneId,
      tabId,
      target: {
        kind: 'snapshot',
        paneId,
        tabId,
        request
      }
    }
    this.syncSnapshot()
  }

  selectOutlineSymbol = (symbol: DocumentSymbolItem): void => {
    const layout = this.tabStore.getSnapshot()
    const activePane = layout.panes[layout.activePaneId]
    const activeTab = getPaneActiveTab(activePane)
    if (!activeTab) return

    if (activeTab.kind === 'diff') {
      this.jumpToDiffLine(activePane.id, activeTab.id, symbol.lineNumber, 'new')
      return
    }

    if (activeTab.kind === 'snapshot') {
      this.jumpToSnapshotLine(
        activePane.id,
        activeTab.id,
        symbol.lineNumber,
        symbol.columnStart,
        symbol.columnEnd
      )
      return
    }

    if (activeTab.kind !== 'document') {
      return
    }

    const buffer = this.bufferStore.getBuffer(activeTab.bufferKey)
    if (!buffer || isImageDocument(buffer)) return

    this.dispatchDocumentJump(
      activePane.id,
      activeTab.id,
      activeTab.bufferKey,
      activeTab.mode,
      buffer.content,
      symbol.lineNumber,
      symbol.columnStart,
      symbol.columnEnd
    )
  }

  private dispatchDocumentJump(
    paneId: PaneId,
    tabId: string,
    bufferKey: string,
    mode: EditorMode,
    content: string,
    lineNumber: number,
    columnStart: number,
    columnEnd: number
  ): void {
    const jumpSeq = ++this.searchJumpSeq
    this.setDocumentSearchJumpTarget({
      paneId,
      tabId,
      bufferKey,
      mode,
      content,
      lineNumber,
      columnStart,
      columnEnd,
      query: '',
      options: { caseSensitive: false, wholeWord: false, useRegex: false },
      nonce: jumpSeq
    })
  }

  private setDocumentSearchJumpTarget(params: {
    paneId: PaneId
    tabId: string
    bufferKey: string
    mode: EditorMode
    content: string
    lineNumber: number
    columnStart: number
    columnEnd: number
    query: string
    options: SearchMatchOptions
    nonce: number
  }): void {
    const {
      paneId,
      tabId,
      bufferKey,
      mode,
      content,
      lineNumber,
      columnStart,
      columnEnd,
      query,
      options,
      nonce
    } = params
    const request: DocumentSearchJumpRequest = {
      paneId,
      tabId,
      query,
      options,
      lineNumber,
      columnStart,
      columnEnd,
      nonce
    }
    this.activeJumpTargetByPane[paneId] = {
      kind: 'document-search',
      paneId,
      tabId,
      bufferKey,
      mode,
      content,
      target: {
        kind: 'document-search',
        paneId,
        tabId,
        request
      }
    }
    this.syncSnapshot()
  }

  reportActiveHeading = (report: OutlineActiveHeadingReport): void => {
    this.latestSpyByPane[report.context.paneId] = {
      context: report.context,
      index: report.headingIndex
    }
    const active = this.resolveActiveOutlineContext()
    if (!isSameOutlineContext(active.context, report.context)) {
      return
    }
    if (report.isUserScroll) {
      this.pinnedOutlineHeading = null
    }
    if (
      !this.spyOutlineHeading ||
      !isSameOutlineContext(this.spyOutlineHeading.context, report.context) ||
      this.spyOutlineHeading.index !== report.headingIndex
    ) {
      this.spyOutlineHeading = { context: report.context, index: report.headingIndex }
    }
    this.syncSnapshot()
  }

  private resolveActiveOutlineContext(): {
    context: OutlineContextTarget | null
    bufferContent: string
  } {
    const layout = this.tabStore.getSnapshot()
    const activePane = layout.panes[layout.activePaneId]
    const activeTab = getPaneActiveTab(activePane)
    if (!activeTab || activeTab.kind !== 'document') {
      return { context: null, bufferContent: '' }
    }
    const activeBuffer = this.bufferStore.getBuffer(activeTab.bufferKey)
    if (!activeBuffer || !isMarkdownDocument(activeBuffer)) {
      return { context: null, bufferContent: '' }
    }
    return {
      context: { paneId: activePane.id, tabId: activeTab.id, mode: activeTab.mode },
      bufferContent: activeBuffer.content
    }
  }

  private resolveValidSpyState(
    activeContext: OutlineContextTarget | null
  ): ActiveOutlineHeadingState | null {
    if (!activeContext) return null
    if (isSpyValidForContext(this.spyOutlineHeading, activeContext)) {
      return this.spyOutlineHeading
    }
    const cached = this.latestSpyByPane[activeContext.paneId] ?? null
    return isSpyValidForContext(cached, activeContext) ? cached : null
  }

  private handleTabTransition = (transition: PaneTabTransition): void => {
    let changed = false

    // Cancel in-flight async search jump if another tab/mode transition occurs before it settles.
    if (this.inFlightJump) {
      const isMatchingTargetOpen =
        (transition.type === 'tab-opened' || transition.type === 'tab-switched') &&
        transition.tab.kind === 'document' &&
        transition.tab.bufferKey === this.inFlightJump.targetBufferKey
      if (
        !isMatchingTargetOpen &&
        (transition.type === 'tab-opened' ||
          transition.type === 'tab-switched' ||
          transition.type === 'tab-closed' ||
          transition.type === 'editor-mode-changed')
      ) {
        this.searchJumpSeq += 1
        this.inFlightJump = null
      }
    }

    for (const paneId of ['primary', 'secondary'] as const) {
      const record = this.activeJumpTargetByPane[paneId]
      if (!record) continue
      const shouldInvalidate =
        record.kind === 'outline' || record.kind === 'document-search'
          ? this.shouldInvalidateTarget(record, transition)
          : this.shouldInvalidateTabJump(record, transition)
      if (shouldInvalidate) {
        this.activeJumpTargetByPane[paneId] = null
        changed = true
      }
    }

    if (changed) {
      this.syncSnapshot()
    }
  }

  private shouldInvalidateTabJump(
    jump: { paneId: PaneId; tabId: string },
    transition: PaneTabTransition
  ): boolean {
    if (
      (transition.type === 'tab-opened' || transition.type === 'tab-switched') &&
      transition.paneId === jump.paneId &&
      transition.tab.id !== jump.tabId
    ) {
      return true
    }
    if (
      transition.type === 'tab-closed' &&
      transition.paneId === jump.paneId &&
      transition.closedTab.id === jump.tabId
    ) {
      return true
    }
    return transition.type === 'tab-moved' && transition.tab.id === jump.tabId
  }

  private shouldInvalidateTarget(
    target: { paneId: PaneId; tabId: string; mode: EditorMode },
    transition: PaneTabTransition
  ): boolean {
    switch (transition.type) {
      case 'tab-opened':
      case 'tab-switched':
        return transition.paneId === target.paneId
      case 'tab-closed':
        return transition.paneId === target.paneId && transition.closedTab.id === target.tabId
      case 'editor-mode-changed':
        return (
          transition.paneId === target.paneId &&
          transition.tab.id === target.tabId &&
          transition.to !== target.mode
        )
      case 'tab-moved':
        return transition.tab.id === target.tabId
      case 'tab-duplicated':
      case 'split-mode-changed':
        return false
    }
  }

  private isTargetBufferStale(target: NavigationTargetBase): boolean {
    const buf = this.bufferStore.getBuffer(target.bufferKey)
    return !buf || buf.content !== target.content
  }

  private handleBufferUpdate = (): void => {
    for (const paneId of ['primary', 'secondary'] as const) {
      const record = this.activeJumpTargetByPane[paneId]
      if (
        record &&
        (record.kind === 'outline' || record.kind === 'document-search') &&
        this.isTargetBufferStale(record)
      ) {
        this.activeJumpTargetByPane[paneId] = null
      }
    }
    this.syncSnapshot()
  }

  private handleLayoutUpdate = (): void => {
    this.syncSnapshot()
  }

  navigateMarkdownLink = (paneId: PaneId, tabId: string, href: string): void => {
    const layout = this.tabStore.getSnapshot()
    const sourceTab = layout.panes[paneId].tabs.find((tab) => tab.id === tabId)
    if (!sourceTab || sourceTab.kind !== 'document') {
      return
    }
    const sourceBuffer = this.bufferStore.getBuffer(sourceTab.bufferKey)
    if (!sourceBuffer || !isMarkdownDocument(sourceBuffer)) {
      return
    }

    const originWorkspaceRoot = this.runtimeContext.workspaceRootPath ?? null
    const resolved = resolveMarkdownLinkTarget(href, {
      workspaceRootPath: originWorkspaceRoot,
      activeFilePath: sourceBuffer.kind === 'workspace' ? sourceBuffer.path : null
    })

    if (resolved.kind === 'noop') {
      return
    }

    const reportError = (message: string | null, error?: unknown): void => {
      const handler = this.reportErrorBannerFn
      if (!handler) return
      if (error !== undefined) {
        handler(message, error)
      } else {
        handler(message)
      }
    }

    if (resolved.kind === 'external') {
      reportError(null)
      if (!this.openExternalUrlFn) {
        reportError(`외부 링크를 열 수 없습니다: ${resolved.url}`)
        return
      }
      void this.openExternalUrlFn(resolved.url).then(
        (opened) => {
          if (!opened) {
            reportError(`외부 링크를 열 수 없습니다: ${resolved.url}`)
          }
        },
        (error) => {
          reportError(`외부 링크를 열 수 없습니다: ${resolved.url}`, error)
        }
      )
      return
    }

    const navSeq = ++this.linkNavigationSeq
    if (resolved.kind === 'error') {
      reportError(resolved.message)
      return
    }

    const scrollToHeadingOrReport = (
      context: OutlineContextTarget,
      content: string,
      slug: string
    ): void => {
      const match = findMarkdownHeadingBySlug(content, slug)
      if (!match) {
        reportError(`섹션을 찾을 수 없습니다: #${slug}`)
        return
      }
      this.dispatchOutlineHeadingScroll(context, content, match.heading, match.index)
      reportError(null)
    }

    if (resolved.kind === 'same-doc-section') {
      scrollToHeadingOrReport(
        { paneId, tabId: sourceTab.id, mode: sourceTab.mode },
        sourceBuffer.content,
        resolved.slug
      )
      return
    }

    reportError(null)
    const isCancelled = (): boolean =>
      this.disposed ||
      this.linkNavigationSeq !== navSeq ||
      (this.runtimeContext.workspaceRootPath ?? null) !== originWorkspaceRoot

    void (async () => {
      const opened = await this.openWorkspaceFileFn(
        resolved.targetPath,
        paneId,
        undefined,
        isCancelled
      )
      if (!opened || isCancelled()) {
        return
      }
      if (resolved.slug !== null) {
        scrollToHeadingOrReport(
          { paneId, tabId: opened.tab.id, mode: opened.tab.mode },
          opened.buffer.content,
          resolved.slug
        )
      }
    })()
  }

  dismissPopover = (): void => {
    if (!this.candidatePopoverState) return
    this.candidatePopoverState = null
    this.syncSnapshot()
  }

  dismissTooltip = (): void => {
    if (!this.notFoundTooltipState) return
    this.notFoundTooltipState = null
    this.syncSnapshot()
  }

  dismissContextMenu = (): void => {
    if (!this.contextMenuState) return
    this.contextMenuState = null
    this.syncSnapshot()
  }

  clampContextMenuPosition = (x: number, y: number): void => {
    if (!this.contextMenuState) return
    this.contextMenuState = {
      ...this.contextMenuState,
      view: { ...this.contextMenuState.view, x, y }
    }
    this.syncSnapshot()
  }

  selectCandidate = (candidate: SymbolCandidateMatch): void => {
    if (!this.candidatePopoverState) return
    const { context } = this.candidatePopoverState
    this.candidatePopoverState = null
    this.syncSnapshot()
    void this.jumpToCandidate(context, candidate)
  }

  private clearSymbolOverlays(): void {
    this.candidatePopoverState = null
    this.notFoundTooltipState = null
    this.contextMenuState = null
  }

  handleSymbolNavigate = (
    paneId: PaneId,
    tabId: string,
    request: SymbolNavigateRequest
  ): void => {
    const resolved = this.resolveSymbolRequestContext(paneId, tabId, request)
    if (!resolved) return

    this.clearSymbolOverlays()
    this.syncSnapshot()

    const seq = ++this.symbolNavSeq
    const callbacks = this.createSymbolSearchCallbacks(resolved.rootPath, resolved.stashHash)

    void resolveSymbolDefinitions({
      symbolName: request.symbolName,
      currentFilePath: resolved.originPath,
      currentFileContent: resolved.originContent ?? null,
      scope: resolved.scope,
      workspaceRootPath: resolved.rootPath,
      changedFilePaths: resolved.activeDiffChangedFiles,
      isInActiveDiffHunk: resolved.isInCurrentDiffHunk
        ? (candidate) => resolved.isInCurrentDiffHunk!(candidate.path, candidate.lineNumber)
        : undefined,
      ...callbacks
    })
      .then((resolution) => {
        if (this.disposed || this.symbolNavSeq !== seq) return
        if (resolution.status === 'not-found') {
          this.runReferencesSearch(
            resolved,
            request,
            (count) => `명확한 선언부를 찾지 못해 참조 ${count}건을 표시합니다`
          )
          return
        }
        if (resolution.status === 'single') {
          void this.jumpToCandidate(resolved.context, resolution.target)
          return
        }
        this.candidatePopoverState = {
          x: request.clientX,
          y: request.clientY,
          symbolName: request.symbolName,
          candidates: resolution.candidates,
          context: resolved.context
        }
        this.syncSnapshot()
      })
      .catch(() => {
        if (this.disposed || this.symbolNavSeq !== seq) return
        this.showNotFoundTooltip(request)
      })
  }

  handleFindReferences = (
    paneId: PaneId,
    tabId: string,
    request: SymbolNavigateRequest
  ): void => {
    const resolved = this.resolveSymbolRequestContext(paneId, tabId, request)
    if (!resolved) return

    this.clearSymbolOverlays()
    this.runReferencesSearch(resolved, request)
  }

  handleSymbolContextMenu = (
    paneId: PaneId,
    tabId: string,
    request: SymbolNavigateRequest
  ): void => {
    this.clearSymbolOverlays()
    this.contextMenuState = {
      view: {
        symbolName: request.symbolName,
        x: request.clientX,
        y: request.clientY
      },
      paneId,
      tabId,
      request
    }
    this.syncSnapshot()
  }

  private dispatchContextMenuAction(
    action: (paneId: PaneId, tabId: string, request: SymbolNavigateRequest) => void
  ): void {
    if (!this.contextMenuState) return
    const { paneId, tabId, request } = this.contextMenuState
    this.contextMenuState = null
    this.syncSnapshot()
    action(paneId, tabId, request)
  }

  runContextMenuGoToDefinition = (): void => {
    this.dispatchContextMenuAction(this.handleSymbolNavigate)
  }

  runContextMenuFindReferences = (): void => {
    this.dispatchContextMenuAction(this.handleFindReferences)
  }

  private resolveDiffTabScopeDetails(tab: DiffTabItem, side: 'old' | 'new') {
    const scope = resolveDiffLineScope(tab.diff.request, side)
    const extraChanged = this.runtimeContext.getActiveDiffChangedFiles?.(tab.diff.request)
    const changedFilePaths = new Set<string>([
      normalizeRepoPath(tab.diff.request.path),
      ...(extraChanged ? Array.from(extraChanged, normalizeRepoPath) : [])
    ])
    const diffState = this.runtimeContext.diffsByKey?.[formatGitDiffTabKey(tab.diff.request)]
    const isInCurrentDiffHunk =
      diffState?.status === 'loaded' && !diffState.diff.isBinary
        ? buildHunkLineChecker(diffState.diff.rawPatch, tab.diff.request.path, side)
        : undefined
    return {
      scope,
      stashHash: tab.diff.request.kind === 'stash' ? tab.diff.request.stashHash : undefined,
      changedFilePaths,
      isInCurrentDiffHunk
    }
  }

  resolveActivePaletteScope = (): SymbolPaletteScopeInfo => {
    const layout = this.tabStore.getSnapshot()
    const activePaneId = layout.activePaneId
    const activeTab = getPaneActiveTab(layout.panes[activePaneId])
    const propRootPath = this.runtimeContext.workspaceRootPath ?? null

    if (activeTab?.kind === 'diff') {
      const side: 'old' | 'new' = 'new'
      const details = this.resolveDiffTabScopeDetails(activeTab, side)
      return {
        scope: details.scope,
        scopeLabel: formatScopeLabel(details.scope),
        stashHash: details.stashHash,
        currentFilePath: activeTab.diff.request.path,
        changedFilePaths: details.changedFilePaths,
        diffTabId: activeTab.id,
        diffSide: side,
        isInCurrentDiffHunk: details.isInCurrentDiffHunk,
        workspaceRootPath: activeTab.diff.workspaceRootPath ?? propRootPath
      }
    }

    if (activeTab?.kind === 'snapshot') {
      return {
        scope: activeTab.snapshot.request.scope,
        scopeLabel: formatScopeLabel(activeTab.snapshot.request.scope),
        stashHash: activeTab.snapshot.request.stashHash,
        currentFilePath: activeTab.snapshot.request.path,
        workspaceRootPath: activeTab.snapshot.workspaceRootPath ?? propRootPath
      }
    }

    const activeBuffer =
      activeTab?.kind === 'document' ? this.bufferStore.getBuffer(activeTab.bufferKey) : undefined
    return {
      scope: { kind: 'working-tree' },
      scopeLabel: '워킹트리',
      currentFilePath:
        activeBuffer && propRootPath ? toRepoRelativePath(activeBuffer.path, propRootPath) : '',
      workspaceRootPath: propRootPath
    }
  }

  jumpToPaletteMatch = (
    match: SymbolCandidateMatch,
    scopeInfo: SymbolPaletteScopeInfo,
    pinned: boolean
  ): void => {
    const layout = this.tabStore.getSnapshot()
    const paneId = layout.activePaneId
    const effectiveRootPath = scopeInfo.workspaceRootPath
    if (!effectiveRootPath) return

    const fallbackOrigin: PaneNavigationEntry = {
      kind: 'document',
      tabId: '',
      bufferKey: '',
      filePath: '',
      lineNumber: 1,
      columnStart: 0,
      columnEnd: 0
    }
    const originEntry =
      this.captureCurrentPaneEntry(paneId, {
        workspaceRootPath: effectiveRootPath,
        fallbackOrigin
      }) ?? fallbackOrigin

    const ctx: SymbolNavigationTargetContext = {
      paneId,
      originEntry,
      scope: scopeInfo.scope,
      stashHash: scopeInfo.stashHash,
      pinned,
      diffTabId: scopeInfo.diffTabId,
      diffSide: scopeInfo.diffSide,
      isInCurrentDiffHunk: scopeInfo.isInCurrentDiffHunk
    }
    void this.jumpToCandidate(ctx, match)
  }

  private selectReferenceMatch = (match: SymbolCandidateMatch): void => {
    const ctx = this.activeReferencesContext
    if (!ctx) return
    const matchKey = formatReferenceMatchKey(match)
    this.referencesSearchState = {
      ...this.referencesSearchState,
      activeMatchKey: matchKey,
      onSelectMatch: this.selectReferenceMatch
    }
    this.syncSnapshot()

    const originEntry =
      this.captureCurrentPaneEntry(ctx.paneId, {
        workspaceRootPath: ctx.rootPath,
        fallbackOrigin: ctx.originEntry
      }) ?? ctx.originEntry
    void this.jumpToCandidate({ ...ctx, originEntry, pinned: false }, match)
  }

  private showNotFoundTooltip(request: SymbolNavigateRequest): void {
    this.notFoundTooltipState = {
      x: request.clientX,
      y: request.clientY,
      symbolName: request.symbolName
    }
    this.syncSnapshot()
  }

  private createSymbolSearchCallbacks(rootPath: string, stashHash?: string) {
    return {
      searchSymbols: (symbolName: string, targetScope: CodeSourceScope) =>
        this.searchSymbolsFn?.({ symbolName, scope: targetScope, maxResults: 80 }) ??
        Promise.resolve([]),
      readFileContent: async (repoRelativePath: string, targetScope: CodeSourceScope) => {
        if (targetScope.kind === 'working-tree') {
          const absPath = joinWorkspacePath(rootPath, repoRelativePath)
          const openBuf = this.bufferStore.getBuffer(getWorkspacePathKey(absPath))
          if (openBuf && openBuf.kind === 'workspace') {
            return openBuf.content
          }
          if (!this.readWorkspaceFileFn) return null
          return await this.readWorkspaceFileFn(absPath)
        }
        if (!this.readGitBlobSnapshotFn) return null
        const blob = await this.readGitBlobSnapshotFn(rootPath, {
          path: repoRelativePath,
          scope: targetScope,
          ...(stashHash ? { stashHash } : {})
        })
        return blob.isBinary ? null : blob.content
      },
      getParserForPath: this.getParserForPathFn
    }
  }

  private resolveSymbolRequestContext(
    paneId: PaneId,
    tabId: string,
    request: SymbolNavigateRequest
  ): ResolvedSymbolRequestContext | null {
    const layout = this.tabStore.getSnapshot()
    const pane = layout.panes[paneId]
    const tab = pane.tabs.find((item) => item.id === tabId)
    if (!tab) return null

    const rootPath =
      this.runtimeContext.workspaceRootPath ??
      (tab.kind === 'diff'
        ? tab.diff.workspaceRootPath
        : tab.kind === 'snapshot'
          ? tab.snapshot.workspaceRootPath
          : undefined) ??
      null
    if (!rootPath) return null

    let originPath = ''
    let originContent: string | undefined
    let scope: CodeSourceScope
    let stashHash: string | undefined
    let activeDiffChangedFiles: ReadonlySet<string> | undefined
    let isInCurrentDiffHunk:
      | ((repoRelativePath: string, lineNumber: number) => boolean)
      | undefined
    let diffTabId: string | undefined
    let diffSide: 'old' | 'new' | undefined

    if (tab.kind === 'diff') {
      const side = request.side ?? 'new'
      const details = this.resolveDiffTabScopeDetails(tab, side)
      scope = details.scope
      stashHash = details.stashHash
      diffTabId = tab.id
      diffSide = side
      originPath =
        side === 'old' && tab.diff.request.origPath
          ? tab.diff.request.origPath
          : tab.diff.request.path
      activeDiffChangedFiles = details.changedFilePaths
      isInCurrentDiffHunk = details.isInCurrentDiffHunk
    } else if (tab.kind === 'snapshot') {
      scope = tab.snapshot.request.scope
      stashHash = tab.snapshot.request.stashHash
      originPath = tab.snapshot.request.path
      const snapState =
        this.runtimeContext.snapshotsByKey?.[formatGitSnapshotTabKey(tab.snapshot.request)]
      if (snapState?.status === 'loaded' && !snapState.snapshot.isBinary) {
        originContent = snapState.snapshot.content
      }
    } else {
      const buffer = this.bufferStore.getBuffer(tab.bufferKey)
      if (!buffer) return null
      scope = { kind: 'working-tree' }
      originPath = toRepoRelativePath(buffer.path, rootPath)
      originContent = buffer.content
    }

    const originEntry = this.captureCurrentPaneEntry(paneId, {
      tabId: tab.id,
      lineNumber: request.lineNumber,
      columnStart: request.columnStart,
      columnEnd: request.columnEnd,
      side: diffSide,
      workspaceRootPath: rootPath
    })
    if (!originEntry) return null

    return {
      rootPath,
      originPath,
      originContent,
      scope,
      stashHash,
      activeDiffChangedFiles,
      isInCurrentDiffHunk,
      diffTabId,
      diffSide,
      context: {
        paneId,
        originEntry,
        scope,
        stashHash,
        pinned: request.shiftKey,
        diffTabId,
        diffSide,
        isInCurrentDiffHunk
      }
    }
  }

  private runReferencesSearch(
    resolved: ResolvedSymbolRequestContext,
    request: SymbolNavigateRequest,
    fallbackNoticeBuilder?: (count: number) => string
  ): void {
    const seq = ++this.referencesSeq
    const scopeLabel = formatScopeLabel(resolved.scope)
    const isExplicit = !fallbackNoticeBuilder

    if (isExplicit) {
      this.referencesSearchState = {
        status: 'loading',
        symbolName: request.symbolName,
        scopeLabel,
        matches: [],
        onSelectMatch: this.selectReferenceMatch
      }
      this.syncSnapshot()
      this.runtimeContext.onRevealReferencesSection?.()
    }

    const callbacks = this.createSymbolSearchCallbacks(resolved.rootPath, resolved.stashHash)
    void resolveSymbolReferences({
      symbolName: request.symbolName,
      currentFilePath: resolved.originPath,
      currentFileContent: resolved.originContent ?? null,
      scope: resolved.scope,
      workspaceRootPath: resolved.rootPath,
      changedFilePaths: resolved.activeDiffChangedFiles,
      isInActiveDiffHunk: resolved.isInCurrentDiffHunk
        ? (candidate) => resolved.isInCurrentDiffHunk!(candidate.path, candidate.lineNumber)
        : undefined,
      ...callbacks
    })
      .then((matches) => {
        if (this.disposed || this.referencesSeq !== seq) return
        if (fallbackNoticeBuilder) {
          const hasOtherReference = matches.some(
            (match) =>
              !(
                match.path === resolved.originPath &&
                match.lineNumber === request.lineNumber &&
                match.columnStart === request.columnStart
              )
          )
          if (!hasOtherReference) {
            this.showNotFoundTooltip(request)
            return
          }
        }

        this.activeReferencesContext = {
          ...resolved.context,
          rootPath: resolved.rootPath
        }
        this.referencesSearchState = {
          status: 'loaded',
          symbolName: request.symbolName,
          scopeLabel,
          ...(fallbackNoticeBuilder ? { fallbackNotice: fallbackNoticeBuilder(matches.length) } : {}),
          matches,
          changedFilePaths: resolved.activeDiffChangedFiles,
          activeMatchKey: null,
          onSelectMatch: this.selectReferenceMatch
        }
        this.syncSnapshot()
        if (fallbackNoticeBuilder) {
          this.runtimeContext.onRevealReferencesSection?.()
        }
      })
      .catch((error: unknown) => {
        if (this.disposed || this.referencesSeq !== seq) return
        if (fallbackNoticeBuilder) {
          this.showNotFoundTooltip(request)
          return
        }
        this.referencesSearchState = {
          status: 'error',
          symbolName: request.symbolName,
          scopeLabel,
          errorMessage: toErrorMessage(error, '레퍼런스를 검색하지 못했습니다.'),
          matches: [],
          onSelectMatch: this.selectReferenceMatch
        }
        this.syncSnapshot()
      })
  }

  private jumpToCandidate = async (
    ctx: SymbolNavigationTargetContext,
    candidate: SymbolCandidateMatch
  ): Promise<void> => {
    const layout = this.tabStore.getSnapshot()
    const { paneId, originEntry, scope, stashHash, pinned } = ctx
    const effectiveRootPath =
      this.runtimeContext.workspaceRootPath ??
      (originEntry.kind !== 'document' ? originEntry.workspaceRootPath : undefined) ??
      null
    if (!effectiveRootPath) return

    this.recordNavigationOrigin(paneId, originEntry)

    const targetDiffTabId =
      ctx.diffTabId && layout.panes[paneId].tabs.some((t) => t.id === ctx.diffTabId)
        ? ctx.diffTabId
        : originEntry.kind === 'diff'
          ? originEntry.tabId
          : undefined

    if (
      targetDiffTabId &&
      ctx.isInCurrentDiffHunk?.(candidate.path, candidate.lineNumber)
    ) {
      const side =
        ctx.diffSide ?? (originEntry.kind === 'diff' ? originEntry.side : 'new')
      this.jumpToDiffLine(paneId, targetDiffTabId, candidate.lineNumber, side)
      return
    }

    if (scope.kind === 'working-tree') {
      const absPath = joinWorkspacePath(effectiveRootPath, candidate.path)
      await this.openFileAtLine(absPath, candidate.lineNumber, candidate.columnStart + 1)
      return
    }

    const openSnap = this.runtimeContext.openSnapshotTab
    if (!openSnap) return
    const snapTab = openSnap(
      {
        path: candidate.path,
        scope,
        ...(stashHash ? { stashHash } : {})
      },
      {
        paneId,
        workspaceRootPath: effectiveRootPath,
        pinned
      }
    )
    this.jumpToSnapshotLine(
      paneId,
      snapTab.id,
      candidate.lineNumber,
      candidate.columnStart,
      candidate.columnEnd
    )
  }

  private syncSnapshot(): void {
    const active = this.resolveActiveOutlineContext()
    if (!isPinValidForContext(this.pinnedOutlineHeading, active.context, active.bufferContent)) {
      this.pinnedOutlineHeading = null
    }
    this.spyOutlineHeading = this.resolveValidSpyState(active.context)

    const nextPrimaryJump = this.activeJumpTargetByPane.primary?.target ?? null
    const nextSecondaryJump = this.activeJumpTargetByPane.secondary?.target ?? null
    const prevJump = this.cachedSnapshot.jumpTargetByPane
    const nextActiveHeadingIndex = this.pinnedOutlineHeading
      ? this.pinnedOutlineHeading.index
      : this.spyOutlineHeading
        ? this.spyOutlineHeading.index
        : null
    const nextPrimaryBack = this.backStackByPane.primary.length > 0
    const nextPrimaryForward = this.forwardStackByPane.primary.length > 0
    const nextSecondaryBack = this.backStackByPane.secondary.length > 0
    const nextSecondaryForward = this.forwardStackByPane.secondary.length > 0
    const nextCandidatePopover = this.candidatePopoverState
    const nextNotFoundTooltip = this.notFoundTooltipState
    const nextContextMenu = this.contextMenuState?.view ?? null
    const nextReferencesState = this.referencesSearchState
    const prevHistory = this.cachedSnapshot.historyByPane

    if (
      prevJump.primary === nextPrimaryJump &&
      prevJump.secondary === nextSecondaryJump &&
      this.cachedSnapshot.activeHeadingIndex === nextActiveHeadingIndex &&
      this.cachedSnapshot.candidatePopover === nextCandidatePopover &&
      this.cachedSnapshot.notFoundTooltip === nextNotFoundTooltip &&
      this.cachedSnapshot.contextMenu === nextContextMenu &&
      this.cachedSnapshot.referencesState === nextReferencesState &&
      prevHistory.primary.canGoBack === nextPrimaryBack &&
      prevHistory.primary.canGoForward === nextPrimaryForward &&
      prevHistory.secondary.canGoBack === nextSecondaryBack &&
      prevHistory.secondary.canGoForward === nextSecondaryForward
    ) {
      return
    }

    this.cachedSnapshot = {
      jumpTargetByPane: {
        primary: nextPrimaryJump,
        secondary: nextSecondaryJump
      },
      activeHeadingIndex: nextActiveHeadingIndex,
      historyByPane: {
        primary: { canGoBack: nextPrimaryBack, canGoForward: nextPrimaryForward },
        secondary: { canGoBack: nextSecondaryBack, canGoForward: nextSecondaryForward }
      },
      candidatePopover: nextCandidatePopover,
      notFoundTooltip: nextNotFoundTooltip,
      contextMenu: nextContextMenu,
      referencesState: nextReferencesState
    }
    for (const listener of this.listeners) {
      listener()
    }
  }
}
