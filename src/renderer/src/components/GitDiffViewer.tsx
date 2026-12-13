import {
  memo,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import type { ThemeMode } from '@shared/config'
import type { GitDiffRequest, GitFileDiff } from '@shared/git'
import type { CompiledSearchMatcher } from '@shared/search'
import { isMarkdownFileName } from '@shared/workspace'
import {
  DEFAULT_SPLIT_RATIO,
  MAX_SPLIT_RATIO,
  MIN_SPLIT_RATIO,
  roundSplitRatio
} from '@shared/window'
import type { CodeBlockHighlightSpan, CodeParser } from '../editor/codeBlockHighlight'
import { isSymbolSupportedFile } from '../editor/codeSymbolExtractor'
import {
  type DocumentFindCriteria,
  type DocumentFindHighlightQuery,
  inspectDomSingleLineSelection
} from '../editor/documentFind'
import {
  compileViewerFindMatches,
  groupFindHighlightsByKey,
  scrollActiveViewerMatchIntoView
} from '../editor/paneFindSession'
import {
  type FindHighlightSpan,
  type HoveredSymbolRange,
  renderCodeViewerLine,
  type RenderCodeViewerLineOptions,
  type SymbolNavigateRequest
} from '../editor/symbolHoverDom'
import { isSymbolModifierPressed } from '../editor/symbolNavigation'
import { type PaneFindControl, usePaneFindSession } from '../hooks/usePaneFindSession'
import { clampToBounds, type RangeBounds } from '../hooks/useViewportBounds'
import type { GitDiffViewMode } from '../stores/PaneTabStore'
import type { GitDiffContentsState } from '../stores/VirtualTabRuntime'
import { findPreviewSearchMatches } from '../editor/markdownPreview'
import { MarkdownPreview } from './MarkdownPreview'
import { ResizableSeparator } from './ResizableSeparator'
import { useCodeLanguageParser } from '../hooks/useCodeLanguageParser'
import {
  formatGitDiffTabKey,
  formatGitFileLabel,
  getGitDiffContextLabel,
  getGitFileBadgeModifier
} from '../utils/gitFilePresentation'
import { useDiffVirtualScroll } from '../hooks/useDiffVirtualScroll'
import {
  type GetLineInteractionProps,
  type LineInteractionProps,
  useLineSymbolHover
} from '../hooks/useSymbolHoverCleanup'
import {
  buildInlineDiffRows,
  buildSideBySideDiffRows,
  parseUnifiedDiff,
  type DiffTextRange,
  type UnifiedDiffSideCell
} from '../utils/unifiedDiff'
import {
  analyzeMarkdownRenderedDiff,
  type FrontmatterDiffEntry,
  type MarkdownDiffBlockAnnotation
} from '../utils/markdownRenderedDiff'
import { DocumentFindBar } from './DocumentFindBar'

export type GitDiffContentState =
  | { status: 'loading' }
  | { status: 'loaded'; diff: GitFileDiff }
  | { status: 'error'; errorMessage: string }

export interface GitDiffNavigationProps {
  /** 1-based index of the current file in the navigation list */
  currentIndex: number
  totalCount: number
  onPrevFile: () => void
  onNextFile: () => void
}

export interface DiffJumpRequest {
  lineNumber: number
  side?: 'old' | 'new'
  nonce: number
}

interface GitDiffViewerProps {
  request: GitDiffRequest
  viewMode: GitDiffViewMode
  state: GitDiffContentState
  contentsState?: GitDiffContentsState
  theme?: ThemeMode
  documentPath?: string
  splitRatio?: number
  onChangeSplitRatio?: (nextRatio: number) => void
  isActive?: boolean
  isShortcutDisabled?: boolean
  findControl?: PaneFindControl
  onChangeViewMode: (nextMode: GitDiffViewMode) => void
  onOpenFile?: (repoRelativePath: string) => void
  onSymbolNavigate?: (request: SymbolNavigateRequest) => void
  onSymbolContextMenu?: (request: SymbolNavigateRequest) => void
  onFindReferences?: (request: SymbolNavigateRequest) => void
  navigation?: GitDiffNavigationProps
  jumpRequest?: DiffJumpRequest | null
}

interface DiffFindMatch {
  rowIndex: number
  side: 'old' | 'new'
  start: number
  end: number
}

const DIFF_ROW_TYPE_CLASS: Record<UnifiedDiffSideCell['type'], string> = {
  context: '',
  delete: ' is-delete',
  add: ' is-add',
  note: ' is-note'
}

function DiffCodeContent({
  marker,
  line,
  interactionProps
}: {
  marker: string
  line: RenderCodeViewerLineOptions
  interactionProps?: LineInteractionProps
}) {
  return (
    <>
      <span className="git-diff-marker" aria-hidden="true">
        {marker}
      </span>
      <span className="git-diff-line-text" {...interactionProps}>
        {renderCodeViewerLine(line)}
      </span>
    </>
  )
}

function SideCell({
  cell,
  side,
  filePath,
  syntaxParser,
  hoveredSymbol,
  findHighlights,
  getLineInteractionProps
}: {
  cell: UnifiedDiffSideCell | null
  side: 'old' | 'new'
  filePath: string
  syntaxParser: CodeParser | null
  hoveredSymbol: HoveredSymbolRange | null
  findHighlights?: readonly FindHighlightSpan[]
  getLineInteractionProps: GetLineInteractionProps
}) {
  if (!cell) {
    return (
      <>
        <td className={`git-diff-gutter is-empty is-${side}`} />
        <td className={`git-diff-code is-empty is-${side}`} />
      </>
    )
  }

  const lineClass = DIFF_ROW_TYPE_CLASS[cell.type]
  const lineNumber = cell.lineNumber

  return (
    <>
      <td className={`git-diff-gutter${lineClass} is-${side}`}>
        {cell.lineNumber ?? ''}
      </td>
      <td className={`git-diff-code${lineClass} is-${side}`}>
        <DiffCodeContent
          marker={cell.marker}
          line={{
            lineText: cell.content,
            filePath,
            syntaxParser,
            lineNumber,
            side,
            hoveredSymbol,
            wordHighlights: cell.wordHighlights,
            findHighlights,
            enableSyntaxHighlight: cell.type !== 'note'
          }}
          interactionProps={getLineInteractionProps(
            cell.content,
            lineNumber,
            side,
            cell.type === 'note'
          )}
        />
      </td>
    </>
  )
}

function DiffSpacerRow({ height, colSpan }: { height: number; colSpan: number }) {
  if (height <= 0) {
    return null
  }
  return (
    <tr className="git-diff-spacer-row" aria-hidden="true">
      <td colSpan={colSpan} style={{ height: `${height}px`, padding: 0, border: 0 }} />
    </tr>
  )
}

function VirtualizedDiffBody<TRow>({
  rows,
  colSpan,
  isVirtualized,
  startIndex,
  topSpacerHeight,
  bottomSpacerHeight,
  renderRow
}: {
  rows: readonly TRow[]
  colSpan: number
  isVirtualized: boolean
  startIndex: number
  topSpacerHeight: number
  bottomSpacerHeight: number
  renderRow: (row: TRow, idx: number, dataRowIndex: number | undefined) => ReactNode
}) {
  return (
    <tbody>
      {isVirtualized && <DiffSpacerRow height={topSpacerHeight} colSpan={colSpan} />}
      {rows.map((row, offset) => {
        const idx = isVirtualized ? startIndex + offset : offset
        return renderRow(row, idx, idx)
      })}
      {isVirtualized && <DiffSpacerRow height={bottomSpacerHeight} colSpan={colSpan} />}
    </tbody>
  )
}

function areNavigationPropsEqual(
  prev: GitDiffNavigationProps | undefined,
  next: GitDiffNavigationProps | undefined
): boolean {
  if (prev === next) {
    return true
  }
  if (!prev || !next) {
    return false
  }
  return (
    prev.currentIndex === next.currentIndex &&
    prev.totalCount === next.totalCount &&
    prev.onPrevFile === next.onPrevFile &&
    prev.onNextFile === next.onNextFile
  )
}

function areGitDiffViewerPropsEqual(
  prev: GitDiffViewerProps,
  next: GitDiffViewerProps
): boolean {
  return (
    prev.request === next.request &&
    prev.viewMode === next.viewMode &&
    prev.state === next.state &&
    prev.contentsState === next.contentsState &&
    prev.theme === next.theme &&
    prev.documentPath === next.documentPath &&
    prev.splitRatio === next.splitRatio &&
    prev.onChangeSplitRatio === next.onChangeSplitRatio &&
    prev.isActive === next.isActive &&
    prev.isShortcutDisabled === next.isShortcutDisabled &&
    prev.findControl === next.findControl &&
    prev.onChangeViewMode === next.onChangeViewMode &&
    prev.onOpenFile === next.onOpenFile &&
    prev.onSymbolNavigate === next.onSymbolNavigate &&
    prev.onSymbolContextMenu === next.onSymbolContextMenu &&
    prev.onFindReferences === next.onFindReferences &&
    prev.jumpRequest === next.jumpRequest &&
    areNavigationPropsEqual(prev.navigation, next.navigation)
  )
}

function measureScrollTableWidth(element: HTMLDivElement | null): number {
  if (!element) {
    return 0
  }
  if (element.clientWidth > 0) {
    return element.clientWidth
  }
  return element.getBoundingClientRect().width
}

function findDiffJumpRowIndex<TRow>(
  rows: readonly TRow[],
  getLineNumbers: (row: TRow) => { oldLine: number | null; newLine: number | null } | null,
  lineNumber: number,
  targetSide: 'old' | 'new'
): number {
  const exactIndex = rows.findIndex((row) => {
    const lines = getLineNumbers(row)
    if (!lines) return false
    return targetSide === 'old' ? lines.oldLine === lineNumber : lines.newLine === lineNumber
  })
  if (exactIndex >= 0) {
    return exactIndex
  }
  return rows.findIndex((row) => {
    const lines = getLineNumbers(row)
    return Boolean(lines && (lines.newLine === lineNumber || lines.oldLine === lineNumber))
  })
}

const DIFF_GUTTER_WIDTH_PX = 48
const DIFF_MIN_CODE_WIDTH_PX = 60
const DIFF_MIN_SIDE_WIDTH_PX = DIFF_GUTTER_WIDTH_PX + DIFF_MIN_CODE_WIDTH_PX

function getDiffSplitRatioBounds(tableWidth?: number): RangeBounds {
  if (typeof tableWidth !== 'number' || !Number.isFinite(tableWidth) || tableWidth <= 0) {
    return { min: MIN_SPLIT_RATIO, max: MAX_SPLIT_RATIO, defaultValue: DEFAULT_SPLIT_RATIO }
  }
  if (tableWidth <= DIFF_MIN_SIDE_WIDTH_PX * 2) {
    return { min: DEFAULT_SPLIT_RATIO, max: DEFAULT_SPLIT_RATIO, defaultValue: DEFAULT_SPLIT_RATIO }
  }
  const minSideRatio = DIFF_MIN_SIDE_WIDTH_PX / tableWidth
  return {
    min: Math.max(MIN_SPLIT_RATIO, minSideRatio),
    max: Math.min(MAX_SPLIT_RATIO, 1 - minSideRatio),
    defaultValue: DEFAULT_SPLIT_RATIO
  }
}

function getDiffSplitColumnWidths(
  ratio: number,
  tableWidth?: number
): { effectiveRatio: number; leftCodeWidth: string; rightCodeWidth: string } {
  const bounds = getDiffSplitRatioBounds(tableWidth)
  const effectiveRatio = clampToBounds(ratio, bounds, 4)
  const leftPct = roundSplitRatio(effectiveRatio * 100)
  const rightPct = roundSplitRatio((1 - effectiveRatio) * 100)
  return {
    effectiveRatio,
    leftCodeWidth: `calc(${leftPct}% - ${DIFF_GUTTER_WIDTH_PX}px)`,
    rightCodeWidth: `calc(${rightPct}% - ${DIFF_GUTTER_WIDTH_PX}px)`
  }
}

function isRenderedFindSearchable(
  viewMode: GitDiffViewMode,
  isFindActive: boolean,
  query: string,
  contents: { isBinary: boolean } | null
): boolean {
  return (
    viewMode === 'rendered' &&
    isFindActive &&
    query.length > 0 &&
    contents !== null &&
    !contents.isBinary
  )
}

function RenderedDiffSection({
  fileKey,
  loadedContents,
  renderedAnalysis,
  effectiveRatio,
  theme,
  documentPath,
  renderedSplitRef,
  oldFindHighlight,
  newFindHighlight,
  onChangeSplitRatio
}: {
  fileKey: string
  loadedContents: NonNullable<Extract<GitDiffContentsState, { status: 'loaded' }>['contents']>
  renderedAnalysis: NonNullable<ReturnType<typeof analyzeMarkdownRenderedDiff>>
  effectiveRatio: number
  theme: ThemeMode
  documentPath?: string
  renderedSplitRef: { current: HTMLDivElement | null }
  oldFindHighlight: DocumentFindHighlightQuery | null
  newFindHighlight: DocumentFindHighlightQuery | null
  onChangeSplitRatio: (nextRatio: number) => void
}) {
  const [activeChangeIndex, setActiveChangeIndex] = useState(-1)
  const [changeNavNonce, setChangeNavNonce] = useState(0)
  const [isFrontmatterExpanded, setIsFrontmatterExpanded] = useState(true)
  const [isScrollSyncEnabled, setIsScrollSyncEnabled] = useState(true)
  const oldPreviewRef = useRef<HTMLDivElement | null>(null)
  const newPreviewRef = useRef<HTMLDivElement | null>(null)
  const scrollSyncSourceRef = useRef<'old' | 'new' | null>(null)
  const scrollSyncRafRef = useRef<number | null>(null)

  const totalRenderedChanges = renderedAnalysis.totalChanges

  useEffect(() => {
    setActiveChangeIndex(-1)
  }, [fileKey, totalRenderedChanges])

  useEffect(() => {
    if (activeChangeIndex < 0 || !renderedSplitRef.current) {
      return
    }
    const targets = renderedSplitRef.current.querySelectorAll(
      `[data-diff-change-index="${activeChangeIndex}"]`
    )
    for (const target of targets) {
      if (typeof target.scrollIntoView === 'function') {
        target.scrollIntoView({ block: 'center' })
      }
    }
  }, [activeChangeIndex, changeNavNonce, renderedSplitRef])

  useEffect(() => {
    if (!isScrollSyncEnabled) {
      scrollSyncSourceRef.current = null
      if (scrollSyncRafRef.current !== null) {
        window.cancelAnimationFrame(scrollSyncRafRef.current)
        scrollSyncRafRef.current = null
      }
      return
    }
    const oldEl = oldPreviewRef.current
    const newEl = newPreviewRef.current
    if (!oldEl || !newEl) {
      return
    }

    const syncScroll = (
      sourceSide: 'old' | 'new',
      sourceEl: HTMLDivElement,
      targetEl: HTMLDivElement
    ): void => {
      if (scrollSyncSourceRef.current !== null && scrollSyncSourceRef.current !== sourceSide) {
        return
      }
      scrollSyncSourceRef.current = sourceSide
      const sourceMax = sourceEl.scrollHeight - sourceEl.clientHeight
      const targetMax = targetEl.scrollHeight - targetEl.clientHeight
      const ratio = sourceMax > 0 ? Math.min(1, Math.max(0, sourceEl.scrollTop / sourceMax)) : 0
      targetEl.scrollTop = targetMax > 0 ? Math.round(ratio * targetMax) : 0

      if (scrollSyncRafRef.current !== null) {
        window.cancelAnimationFrame(scrollSyncRafRef.current)
      }
      scrollSyncRafRef.current = window.requestAnimationFrame(() => {
        scrollSyncSourceRef.current = null
        scrollSyncRafRef.current = null
      })
    }

    const handleOldScroll = (): void => syncScroll('old', oldEl, newEl)
    const handleNewScroll = (): void => syncScroll('new', newEl, oldEl)

    oldEl.addEventListener('scroll', handleOldScroll, { passive: true })
    newEl.addEventListener('scroll', handleNewScroll, { passive: true })
    return () => {
      oldEl.removeEventListener('scroll', handleOldScroll)
      newEl.removeEventListener('scroll', handleNewScroll)
      if (scrollSyncRafRef.current !== null) {
        window.cancelAnimationFrame(scrollSyncRafRef.current)
        scrollSyncRafRef.current = null
      }
      scrollSyncSourceRef.current = null
    }
  }, [isScrollSyncEnabled, loadedContents])

  const handleNavigateChange = useCallback(
    (delta: 1 | -1) => {
      if (totalRenderedChanges <= 0) {
        return
      }
      setActiveChangeIndex((prev) => {
        if (prev < 0) {
          return delta > 0 ? 0 : totalRenderedChanges - 1
        }
        return (prev + delta + totalRenderedChanges) % totalRenderedChanges
      })
      setChangeNavNonce((n) => n + 1)
    },
    [totalRenderedChanges]
  )

  return (
    <div className="git-diff-rendered-container">
      <div className="git-diff-rendered-subheader">
        <button
          type="button"
          className={`git-diff-toggle-btn git-diff-rendered-sync-btn${isScrollSyncEnabled ? ' is-active' : ''}`}
          aria-pressed={isScrollSyncEnabled}
          onClick={() => setIsScrollSyncEnabled((prev) => !prev)}
        >
          스크롤 동기화
        </button>
        <div className="git-diff-rendered-change-nav" role="group" aria-label="변경 블록 탐색">
          <button
            type="button"
            className="git-diff-nav-btn"
            aria-label="이전 변경"
            title="이전 변경"
            disabled={totalRenderedChanges === 0}
            onClick={() => handleNavigateChange(-1)}
          >
            ↑
          </button>
          <span className="git-diff-nav-counter">
            {`${activeChangeIndex >= 0 ? activeChangeIndex + 1 : 0} / ${totalRenderedChanges} 변경`}
          </span>
          <button
            type="button"
            className="git-diff-nav-btn"
            aria-label="다음 변경"
            title="다음 변경"
            disabled={totalRenderedChanges === 0}
            onClick={() => handleNavigateChange(1)}
          >
            ↓
          </button>
        </div>
      </div>
      <RenderedFrontmatterCard
        entries={renderedAnalysis.frontmatterChanges}
        isExpanded={isFrontmatterExpanded}
        onToggle={() => setIsFrontmatterExpanded((prev) => !prev)}
      />
      <div
        ref={renderedSplitRef}
        className="git-diff-rendered-split"
        data-testid="diff-rendered"
      >
        <RenderedDiffPane
          side="old"
          label={loadedContents.oldLabel}
          content={loadedContents.oldContent}
          emptyMessage="새 파일 — 이전 버전이 없습니다."
          flexBasisPct={roundSplitRatio(effectiveRatio * 100)}
          theme={theme}
          documentPath={documentPath}
          diffBlocks={renderedAnalysis.oldBlocks}
          activeDiffChangeIndex={activeChangeIndex}
          findHighlight={oldFindHighlight}
          scrollContainerRef={oldPreviewRef}
        />
        <ResizableSeparator
          orientation="vertical"
          mode="ratio"
          value={effectiveRatio}
          bounds={{
            min: MIN_SPLIT_RATIO,
            max: MAX_SPLIT_RATIO,
            defaultValue: DEFAULT_SPLIT_RATIO
          }}
          containerRef={renderedSplitRef}
          ariaLabel="렌더링 비교 좌우 비율 조절"
          bodyClassName="is-resizing-diff-split"
          className="git-diff-rendered-resizer"
          onChange={onChangeSplitRatio}
        />
        <RenderedDiffPane
          side="new"
          label={loadedContents.newLabel}
          content={loadedContents.newContent}
          emptyMessage="삭제된 파일 — 이후 버전이 없습니다."
          flexBasisPct={roundSplitRatio((1 - effectiveRatio) * 100)}
          theme={theme}
          documentPath={documentPath}
          diffBlocks={renderedAnalysis.newBlocks}
          activeDiffChangeIndex={activeChangeIndex}
          findHighlight={newFindHighlight}
          scrollContainerRef={newPreviewRef}
        />
      </div>
    </div>
  )
}

function buildRenderedPaneFindHighlight(
  content: string | null,
  criteria: DocumentFindCriteria,
  activeMatchIndex: number,
  matchOffset: number,
  matchCount: number,
  scrollNonce: number
): DocumentFindHighlightQuery | null {
  if (content === null) {
    return null
  }
  const isSideActive =
    activeMatchIndex >= matchOffset && activeMatchIndex < matchOffset + matchCount
  return {
    isActive: true,
    criteria,
    activeIndex: isSideActive ? activeMatchIndex - matchOffset : -1,
    scrollNonce: isSideActive ? scrollNonce : 0
  }
}

function resolveRenderedSideFind(
  content: string | null,
  criteria: DocumentFindCriteria
): { matchCount: number; errorMessage: string | null } {
  return content !== null
    ? findPreviewSearchMatches(content, criteria)
    : { matchCount: 0, errorMessage: null }
}

function RenderedDiffPane({
  side,
  label,
  content,
  emptyMessage,
  flexBasisPct,
  theme,
  documentPath,
  diffBlocks,
  activeDiffChangeIndex,
  findHighlight,
  scrollContainerRef
}: {
  side: 'old' | 'new'
  label: string
  content: string | null
  emptyMessage: string
  flexBasisPct: number
  theme: ThemeMode
  documentPath?: string
  diffBlocks?: readonly MarkdownDiffBlockAnnotation[] | null
  activeDiffChangeIndex?: number | null
  findHighlight?: DocumentFindHighlightQuery | null
  scrollContainerRef?: { current: HTMLDivElement | null }
}) {
  return (
    <div
      className={`git-diff-rendered-pane is-${side}`}
      style={{ flexBasis: `${flexBasisPct}%` }}
    >
      <div className="git-diff-rendered-pane-header">{label}</div>
      {content === null ? (
        <div className="git-diff-empty-state">{emptyMessage}</div>
      ) : (
        <MarkdownPreview
          content={content}
          scrollTop={0}
          theme={theme}
          documentPath={documentPath}
          diffBlocks={diffBlocks}
          activeDiffChangeIndex={activeDiffChangeIndex}
          findHighlight={findHighlight}
          scrollContainerRef={scrollContainerRef}
          testId={`diff-rendered-${side}`}
        />
      )}
    </div>
  )
}

const FRONTMATTER_STATUS_LABEL: Record<FrontmatterDiffEntry['status'], string> = {
  added: '추가',
  removed: '삭제',
  modified: '수정'
}

function RenderedFrontmatterCard({
  entries,
  isExpanded,
  onToggle
}: {
  entries: readonly FrontmatterDiffEntry[]
  isExpanded: boolean
  onToggle: () => void
}) {
  if (entries.length === 0) {
    return null
  }
  return (
    <div className="git-diff-frontmatter-card">
      <button
        type="button"
        className="git-diff-frontmatter-toggle"
        aria-expanded={isExpanded}
        onClick={onToggle}
      >
        <span className="git-diff-frontmatter-chevron" aria-hidden="true">
          {isExpanded ? '▾' : '▸'}
        </span>
        <span className="git-diff-frontmatter-title">프론트매터 변경</span>
        <span className="git-diff-frontmatter-count">{entries.length}</span>
      </button>
      {isExpanded && (
        <ul className="git-diff-frontmatter-list">
          {entries.map((entry) => (
            <li
              key={entry.key}
              className={`git-diff-frontmatter-item is-${entry.status}`}
            >
              <span className="git-diff-frontmatter-badge">
                {FRONTMATTER_STATUS_LABEL[entry.status]}
              </span>
              <span className="git-diff-frontmatter-key">{entry.key}</span>
              <span className="git-diff-frontmatter-values">
                {entry.status === 'modified' ? (
                  <>
                    <span className="git-diff-frontmatter-old">{entry.oldValue}</span>
                    <span className="git-diff-frontmatter-arrow" aria-hidden="true">
                      →
                    </span>
                    <span className="git-diff-frontmatter-new">{entry.newValue}</span>
                  </>
                ) : entry.status === 'removed' ? (
                  <span className="git-diff-frontmatter-old">{entry.oldValue}</span>
                ) : (
                  <span className="git-diff-frontmatter-new">{entry.newValue}</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function GitDiffViewerInner({
  request,
  viewMode,
  state,
  contentsState = { status: 'loading' },
  theme = 'light',
  documentPath,
  splitRatio,
  onChangeSplitRatio,
  isActive = true,
  isShortcutDisabled = false,
  findControl,
  onChangeViewMode,
  onOpenFile,
  onSymbolNavigate,
  onSymbolContextMenu,
  onFindReferences,
  navigation,
  jumpRequest = null
}: GitDiffViewerProps) {
  const [uncontrolledSplitRatio, setUncontrolledSplitRatio] = useState(DEFAULT_SPLIT_RATIO)
  const [observedScrollElement, setObservedScrollElement] = useState<HTMLDivElement | null>(null)
  const [tableWidth, setTableWidth] = useState(0)
  const scrollElementRef = useRef<HTMLDivElement | null>(null)
  const tableRef = useRef<HTMLTableElement | null>(null)
  const renderedSplitRef = useRef<HTMLDivElement | null>(null)

  const activeSplitRatio = splitRatio ?? uncontrolledSplitRatio
  const handleChangeSplitRatio = useCallback(
    (nextRatio: number) => {
      if (splitRatio === undefined) {
        setUncontrolledSplitRatio(nextRatio)
      }
      onChangeSplitRatio?.(nextRatio)
    },
    [splitRatio, onChangeSplitRatio]
  )

  const { effectiveRatio, leftCodeWidth, rightCodeWidth } = useMemo(
    () => getDiffSplitColumnWidths(activeSplitRatio, tableWidth),
    [activeSplitRatio, tableWidth]
  )
  const splitBounds = useMemo(() => getDiffSplitRatioBounds(tableWidth), [tableWidth])
  const loadedDiff = state.status === 'loaded' ? state.diff : null
  const displayFile = loadedDiff ?? request
  const isMarkdown = isMarkdownFileName(displayFile.path)
  const effectiveViewMode: GitDiffViewMode =
    !isMarkdown && viewMode === 'rendered' ? 'side-by-side' : viewMode
  const loadedContents =
    effectiveViewMode === 'rendered' && contentsState.status === 'loaded'
      ? contentsState.contents
      : null
  const displayPath = formatGitFileLabel(displayFile)
  const contextLabel = getGitDiffContextLabel(request)
  const canOpenFile = loadedDiff?.existsInWorkspace === true && displayFile.status !== 'D'

  const activeSyntaxParser = useCodeLanguageParser(displayFile.path)

  const parsed = useMemo(
    () => (loadedDiff && !loadedDiff.isBinary ? parseUnifiedDiff(loadedDiff.rawPatch) : null),
    [loadedDiff]
  )
  const sideBySideRows = useMemo(
    () => (parsed && viewMode === 'side-by-side' ? buildSideBySideDiffRows(parsed) : []),
    [parsed, viewMode]
  )
  const inlineRows = useMemo(
    () => (parsed && viewMode === 'inline' ? buildInlineDiffRows(parsed) : []),
    [parsed, viewMode]
  )
  const fileKey = useMemo(() => formatGitDiffTabKey(request), [request])
  const renderedAnalysis = useMemo(() => {
    if (effectiveViewMode !== 'rendered' || !loadedContents || loadedContents.isBinary) {
      return null
    }
    return analyzeMarkdownRenderedDiff({
      oldContent: loadedContents.oldContent,
      newContent: loadedContents.newContent,
      rawPatch: loadedDiff?.rawPatch
    })
  }, [effectiveViewMode, loadedContents, loadedDiff?.rawPatch])
  const totalRows = viewMode === 'side-by-side' ? sideBySideRows.length : inlineRows.length
  const {
    isVirtualized,
    startIndex,
    endIndex,
    topSpacerHeight,
    bottomSpacerHeight,
    scrollContainerRef,
    scrollToRowIndex
  } = useDiffVirtualScroll({
    totalRows,
    fileKey,
    viewMode,
    patchIdentity: parsed,
    layoutKey: viewMode === 'side-by-side' ? effectiveRatio : undefined
  })

  const [highlightedRowIndex, setHighlightedRowIndex] = useState<number | null>(null)
  const isSymbolNavEnabled = isSymbolSupportedFile(displayFile.path) && activeSyntaxParser !== null
  const {
    hoveredSymbol,
    clearHover,
    getLineInteractionProps,
    handleViewerKeyDown
  } = useLineSymbolHover({
    isSymbolNavEnabled,
    activeSyntaxParser,
    onSymbolNavigate,
    onSymbolContextMenu,
    onFindReferences
  })

  useEffect(() => {
    setHighlightedRowIndex(null)
    clearHover()
  }, [clearHover, fileKey])

  useEffect(() => {
    if (!jumpRequest || jumpRequest.nonce <= 0 || totalRows === 0) {
      return
    }
    const targetSide = jumpRequest.side ?? 'new'
    const matchedIndex =
      viewMode === 'side-by-side'
        ? findDiffJumpRowIndex(
            sideBySideRows,
            (row) =>
              row.kind === 'pair'
                ? {
                    oldLine: row.oldCell?.lineNumber ?? null,
                    newLine: row.newCell?.lineNumber ?? null
                  }
                : null,
            jumpRequest.lineNumber,
            targetSide
          )
        : findDiffJumpRowIndex(
            inlineRows,
            (row) =>
              row.kind === 'line'
                ? { oldLine: row.oldLineNumber, newLine: row.newLineNumber }
                : null,
            jumpRequest.lineNumber,
            targetSide
          )

    if (matchedIndex >= 0) {
      setHighlightedRowIndex(matchedIndex)
      scrollToRowIndex(matchedIndex)
    }
  }, [jumpRequest, totalRows, viewMode, sideBySideRows, inlineRows, scrollToRowIndex])

  const combinedScrollRef = useCallback(
    (element: HTMLDivElement | null) => {
      scrollElementRef.current = element
      setObservedScrollElement(element)
      scrollContainerRef(element)
    },
    [scrollContainerRef]
  )

  useEffect(() => {
    if (viewMode !== 'side-by-side' || !observedScrollElement) {
      setTableWidth(0)
      return
    }

    const syncWidth = () => {
      const nextWidth = measureScrollTableWidth(observedScrollElement)
      setTableWidth((prev) => (prev === nextWidth ? prev : nextWidth))
    }

    syncWidth()

    if (typeof ResizeObserver === 'undefined') {
      return
    }
    const observer = new ResizeObserver(() => {
      syncWidth()
    })
    observer.observe(observedScrollElement)
    return () => {
      observer.disconnect()
    }
  }, [observedScrollElement, viewMode])

  const computeDiffMatches = useCallback(
    (matcher: CompiledSearchMatcher): DiffFindMatch[] => {
      const results: DiffFindMatch[] = []
      if (viewMode === 'side-by-side') {
        for (let rowIndex = 0; rowIndex < sideBySideRows.length; rowIndex += 1) {
          const row = sideBySideRows[rowIndex]
          if (row.kind !== 'pair') continue
          if (row.oldCell && row.oldCell.type !== 'note') {
            for (const span of matcher.findMatches(row.oldCell.content)) {
              results.push({ rowIndex, side: 'old', start: span.start, end: span.end })
            }
          }
          if (row.newCell && row.newCell.type !== 'note') {
            for (const span of matcher.findMatches(row.newCell.content)) {
              results.push({ rowIndex, side: 'new', start: span.start, end: span.end })
            }
          }
        }
      } else {
        for (let rowIndex = 0; rowIndex < inlineRows.length; rowIndex += 1) {
          const row = inlineRows[rowIndex]
          if (row.kind !== 'line' || row.lineType === 'note') continue
          const side: 'old' | 'new' = row.lineType === 'delete' ? 'old' : 'new'
          for (const span of matcher.findMatches(row.content)) {
            results.push({ rowIndex, side, start: span.start, end: span.end })
          }
        }
      }
      return results
    },
    [viewMode, sideBySideRows, inlineRows]
  )

  const readDiffSelection = useCallback(() => {
    if (effectiveViewMode === 'rendered') {
      return inspectDomSingleLineSelection(
        renderedSplitRef.current,
        '.git-diff-rendered-pane-header, .document-find-bar'
      ).value
    }
    return inspectDomSingleLineSelection(
      scrollElementRef.current,
      '.git-diff-gutter, .git-diff-marker, .git-diff-hunk-row, .document-find-bar'
    ).value
  }, [effectiveViewMode])

  const resolveDiffMatches = useCallback(
    (criteria: DocumentFindCriteria, isFindActiveNow: boolean) => {
      if (effectiveViewMode === 'rendered') {
        const emptyRendered = {
          matches: [] as DiffFindMatch[],
          matchCount: 0,
          errorMessage: null as string | null,
          renderedOldMatchCount: 0,
          renderedNewMatchCount: 0
        }
        if (!isRenderedFindSearchable(effectiveViewMode, isFindActiveNow, criteria.query, loadedContents)) {
          return emptyRendered
        }
        const oldResult = resolveRenderedSideFind(loadedContents!.oldContent, criteria)
        const newResult = resolveRenderedSideFind(loadedContents!.newContent, criteria)
        const errorMessage = oldResult.errorMessage ?? newResult.errorMessage
        if (errorMessage) {
          return { ...emptyRendered, errorMessage }
        }
        return {
          matches: [] as DiffFindMatch[],
          matchCount: oldResult.matchCount + newResult.matchCount,
          errorMessage: null,
          renderedOldMatchCount: oldResult.matchCount,
          renderedNewMatchCount: newResult.matchCount
        }
      }

      const rawResult = compileViewerFindMatches(isFindActiveNow, criteria, computeDiffMatches)
      return {
        ...rawResult,
        renderedOldMatchCount: 0,
        renderedNewMatchCount: 0
      }
    },
    [computeDiffMatches, effectiveViewMode, loadedContents]
  )

  const handleScrollToDiffMatch = useCallback(
    (activeIdx: number, result: { matches: DiffFindMatch[] }) => {
      if (effectiveViewMode === 'rendered') {
        return
      }
      const activeMatch = result.matches[activeIdx]
      if (!activeMatch) return
      scrollToRowIndex(activeMatch.rowIndex)
      scrollActiveViewerMatchIntoView(scrollElementRef.current)
    },
    [effectiveViewMode, scrollToRowIndex]
  )

  const {
    isFindActive,
    criteria: findCriteria,
    matchResult: {
      matches: findMatches,
      renderedOldMatchCount,
      renderedNewMatchCount
    },
    activeMatchIndex,
    scrollNonce: findScrollNonce,
    findBarProps
  } = usePaneFindSession({
    findControl,
    isActive,
    isShortcutDisabled,
    enableWindowShortcut: true,
    readSelection: readDiffSelection,
    resolveMatches: resolveDiffMatches,
    onScrollToMatch: handleScrollToDiffMatch
  })

  const { oldFindHighlight, newFindHighlight } = useMemo<{
    oldFindHighlight: DocumentFindHighlightQuery | null
    newFindHighlight: DocumentFindHighlightQuery | null
  }>(() => {
    if (!isRenderedFindSearchable(effectiveViewMode, isFindActive, findCriteria.query, loadedContents)) {
      return { oldFindHighlight: null, newFindHighlight: null }
    }
    return {
      oldFindHighlight: buildRenderedPaneFindHighlight(
        loadedContents!.oldContent,
        findCriteria,
        activeMatchIndex,
        0,
        renderedOldMatchCount,
        findScrollNonce
      ),
      newFindHighlight: buildRenderedPaneFindHighlight(
        loadedContents!.newContent,
        findCriteria,
        activeMatchIndex,
        renderedOldMatchCount,
        renderedNewMatchCount,
        findScrollNonce
      )
    }
  }, [
    activeMatchIndex,
    effectiveViewMode,
    findCriteria,
    findScrollNonce,
    isFindActive,
    loadedContents,
    renderedNewMatchCount,
    renderedOldMatchCount
  ])

  const findHighlightsByCell = useMemo(
    () => groupFindHighlightsByKey(findMatches, activeMatchIndex, (m) => `${m.rowIndex}:${m.side}`),
    [findMatches, activeMatchIndex]
  )
  const visibleSideBySideRows = isVirtualized
    ? sideBySideRows.slice(startIndex, endIndex)
    : sideBySideRows
  const visibleInlineRows = isVirtualized ? inlineRows.slice(startIndex, endIndex) : inlineRows

  return (
    <section
      className="git-diff-viewer"
      aria-label={`${displayFile.path} Diff 뷰어`}
      tabIndex={-1}
      onKeyDown={handleViewerKeyDown}
    >
      <header className="git-diff-header">
        <div className="git-diff-meta">
          <span className={`git-badge git-badge--${getGitFileBadgeModifier(displayFile.status)}`}>
            {displayFile.status}
          </span>
          <span className="git-diff-file-path" title={displayPath}>
            {displayPath}
          </span>
          <span className="git-diff-context-badge">{contextLabel}</span>
        </div>

        <div className="git-diff-actions">
          {navigation && navigation.totalCount > 0 && (
            <div className="git-diff-nav" role="group" aria-label="파일 탐색">
              <button
                type="button"
                className="git-diff-nav-btn"
                aria-label="이전 파일"
                title="이전 파일"
                disabled={navigation.currentIndex <= 1}
                onClick={navigation.onPrevFile}
              >
                ↑
              </button>
              <span className="git-diff-nav-counter">
                {`${navigation.currentIndex} / ${navigation.totalCount}`}
              </span>
              <button
                type="button"
                className="git-diff-nav-btn"
                aria-label="다음 파일"
                title="다음 파일"
                disabled={navigation.currentIndex >= navigation.totalCount}
                onClick={navigation.onNextFile}
              >
                ↓
              </button>
            </div>
          )}
          <div className="git-diff-mode-toggle" role="group" aria-label="Diff 보기 방식">
            <button
              type="button"
              className={`git-diff-toggle-btn${effectiveViewMode === 'side-by-side' ? ' is-active' : ''}`}
              aria-pressed={effectiveViewMode === 'side-by-side'}
              onClick={() => onChangeViewMode('side-by-side')}
            >
              {isMarkdown ? '원문 좌우' : '좌우 비교'}
            </button>
            <button
              type="button"
              className={`git-diff-toggle-btn${effectiveViewMode === 'inline' ? ' is-active' : ''}`}
              aria-pressed={effectiveViewMode === 'inline'}
              onClick={() => onChangeViewMode('inline')}
            >
              {isMarkdown ? '원문 인라인' : '인라인'}
            </button>
            {isMarkdown && (
              <button
                type="button"
                className={`git-diff-toggle-btn${effectiveViewMode === 'rendered' ? ' is-active' : ''}`}
                aria-pressed={effectiveViewMode === 'rendered'}
                onClick={() => onChangeViewMode('rendered')}
              >
                렌더링 비교
              </button>
            )}
          </div>
          <button
            type="button"
            className="btn btn-sm git-diff-open-btn"
            disabled={!canOpenFile}
            onClick={() => onOpenFile?.(displayFile.path)}
          >
            파일 열기
          </button>
        </div>
      </header>

      {(effectiveViewMode === 'rendered'
        ? loadedContents?.isTruncated
        : loadedDiff?.isTruncated) && (
        <div className="git-diff-warning-banner" role="status">
          1MB를 초과하는 대용량 Diff이므로 앞부분 1MB만 표시합니다.
        </div>
      )}

      <div className="viewer-body-container">
        {findBarProps && <DocumentFindBar {...findBarProps} />}
        {effectiveViewMode === 'rendered' ? (
          contentsState.status === 'loading' ? (
            <div className="git-diff-empty-state">Diff 불러오는 중...</div>
          ) : contentsState.status === 'error' ? (
            <div className="git-diff-empty-state is-error" role="alert">
              {contentsState.errorMessage}
            </div>
          ) : loadedContents?.isBinary ? (
            <div className="git-diff-empty-state">바이너리 파일은 Diff 미리보기를 지원하지 않습니다.</div>
          ) : loadedContents && renderedAnalysis ? (
            <RenderedDiffSection
              fileKey={fileKey}
              loadedContents={loadedContents}
              renderedAnalysis={renderedAnalysis}
              effectiveRatio={effectiveRatio}
              theme={theme}
              documentPath={documentPath}
              renderedSplitRef={renderedSplitRef}
              oldFindHighlight={oldFindHighlight}
              newFindHighlight={newFindHighlight}
              onChangeSplitRatio={handleChangeSplitRatio}
            />
          ) : null
        ) : state.status === 'loading' ? (
          <div className="git-diff-empty-state">Diff 불러오는 중...</div>
        ) : state.status === 'error' ? (
          <div className="git-diff-empty-state is-error" role="alert">
            {state.errorMessage}
          </div>
        ) : loadedDiff?.isBinary ? (
          <div className="git-diff-empty-state">바이너리 파일은 Diff 미리보기를 지원하지 않습니다.</div>
        ) : !parsed || parsed.hunks.length === 0 ? (
          <div className="git-diff-empty-state">표시할 텍스트 변경 사항이 없습니다.</div>
        ) : (
          <div className="git-diff-split-body">
            <div
              ref={combinedScrollRef}
              className="git-diff-scroll"
              data-testid={viewMode === 'side-by-side' ? 'diff-side-by-side' : 'diff-inline'}
            >
              {viewMode === 'side-by-side' ? (
                <table ref={tableRef} className="git-diff-table git-diff-table--split">
                  <colgroup>
                    <col className="git-diff-col-gutter" />
                    <col className="git-diff-col-code" style={{ width: leftCodeWidth }} />
                    <col className="git-diff-col-gutter" />
                    <col className="git-diff-col-code" style={{ width: rightCodeWidth }} />
                  </colgroup>
                  <VirtualizedDiffBody
                    rows={visibleSideBySideRows}
                    colSpan={4}
                    isVirtualized={isVirtualized}
                    startIndex={startIndex}
                    topSpacerHeight={topSpacerHeight}
                    bottomSpacerHeight={bottomSpacerHeight}
                    renderRow={(row, idx, dataRowIndex) =>
                      row.kind === 'hunk' ? (
                        <tr
                          key={`hunk-${idx}`}
                          data-row-index={dataRowIndex}
                          className="git-diff-hunk-row"
                        >
                          <td colSpan={4} className="git-diff-hunk-cell">
                            {row.header}
                          </td>
                        </tr>
                      ) : (
                        <tr
                          key={`row-${idx}`}
                          data-row-index={dataRowIndex}
                          className={`git-diff-row${highlightedRowIndex === idx ? ' is-jump-highlight' : ''}`}
                        >
                          <SideCell
                            cell={row.oldCell}
                            side="old"
                            filePath={displayFile.path}
                            syntaxParser={activeSyntaxParser}
                            hoveredSymbol={hoveredSymbol}
                            findHighlights={findHighlightsByCell.get(`${idx}:old`)}
                            getLineInteractionProps={getLineInteractionProps}
                          />
                          <SideCell
                            cell={row.newCell}
                            side="new"
                            filePath={displayFile.path}
                            syntaxParser={activeSyntaxParser}
                            hoveredSymbol={hoveredSymbol}
                            findHighlights={findHighlightsByCell.get(`${idx}:new`)}
                            getLineInteractionProps={getLineInteractionProps}
                          />
                        </tr>
                      )
                    }
                  />
                </table>
              ) : (
                <table className="git-diff-table git-diff-table--inline">
                  <colgroup>
                    <col className="git-diff-col-gutter" />
                    <col className="git-diff-col-gutter" />
                    <col className="git-diff-col-code" />
                  </colgroup>
                  <VirtualizedDiffBody
                    rows={visibleInlineRows}
                    colSpan={3}
                    isVirtualized={isVirtualized}
                    startIndex={startIndex}
                    topSpacerHeight={topSpacerHeight}
                    bottomSpacerHeight={bottomSpacerHeight}
                    renderRow={(row, idx, dataRowIndex) => {
                      if (row.kind === 'hunk') {
                        return (
                          <tr
                            key={`hunk-${idx}`}
                            data-row-index={dataRowIndex}
                            className="git-diff-hunk-row"
                          >
                            <td colSpan={3} className="git-diff-hunk-cell">
                              {row.header}
                            </td>
                          </tr>
                        )
                      }
                      const inlineSide: 'old' | 'new' = row.lineType === 'delete' ? 'old' : 'new'
                      const inlineLineNumber =
                        inlineSide === 'old' ? row.oldLineNumber : row.newLineNumber
                      return (
                        <tr
                          key={`row-${idx}`}
                          data-row-index={dataRowIndex}
                          className={`git-diff-row${DIFF_ROW_TYPE_CLASS[row.lineType]}${highlightedRowIndex === idx ? ' is-jump-highlight' : ''}`}
                        >
                          <td className="git-diff-gutter">{row.oldLineNumber ?? ''}</td>
                          <td className="git-diff-gutter">{row.newLineNumber ?? ''}</td>
                          <td className="git-diff-code">
                            <DiffCodeContent
                              marker={row.marker}
                              line={{
                                lineText: row.content,
                                filePath: displayFile.path,
                                syntaxParser: activeSyntaxParser,
                                lineNumber: inlineLineNumber,
                                side: inlineSide,
                                hoveredSymbol,
                                wordHighlights: row.wordHighlights,
                                findHighlights: findHighlightsByCell.get(`${idx}:${inlineSide}`),
                                enableSyntaxHighlight: row.lineType !== 'note'
                              }}
                              interactionProps={getLineInteractionProps(
                                row.content,
                                inlineLineNumber,
                                inlineSide,
                                row.lineType === 'note'
                              )}
                            />
                          </td>
                        </tr>
                      )
                    }}
                  />
                </table>
              )}
            </div>
            {viewMode === 'side-by-side' && (
              <ResizableSeparator
                orientation="vertical"
                mode="ratio"
                value={effectiveRatio}
                bounds={splitBounds}
                precision={4}
                containerRef={tableRef}
                ariaLabel="Diff 좌우 비교 비율 조절"
                bodyClassName="is-resizing-diff-split"
                className="git-diff-split-resizer"
                style={{
                  left:
                    tableWidth > 0
                      ? `${effectiveRatio * tableWidth}px`
                      : `${roundSplitRatio(effectiveRatio * 100)}%`
                }}
                onChange={handleChangeSplitRatio}
              />
            )}
          </div>
        )}
      </div>
    </section>
  )
}

export const GitDiffViewer = memo(GitDiffViewerInner, areGitDiffViewerPropsEqual)
