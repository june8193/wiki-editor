import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ThemeMode } from '@shared/config'
import {
  DEFAULT_SPLIT_RATIO,
  MAX_SPLIT_RATIO,
  MIN_SPLIT_RATIO,
  roundSplitRatio
} from '@shared/window'
import {
  type DocumentFindCriteria,
  type DocumentFindHighlightQuery,
  inspectDomSingleLineSelection
} from '../editor/documentFind'
import { findPreviewSearchMatches } from '../editor/markdownPreview'
import { type PaneFindControl, usePaneFindSession } from '../hooks/usePaneFindSession'
import { clampToBounds, type RangeBounds } from '../hooks/useViewportBounds'
import type { GitDiffContentsState } from '../stores/VirtualTabRuntime'
import {
  analyzeMarkdownRenderedDiff,
  type FrontmatterDiffEntry,
  type MarkdownDiffBlockAnnotation
} from '../utils/markdownRenderedDiff'
import { DocumentFindBar } from './DocumentFindBar'
import { MarkdownPreview } from './MarkdownPreview'
import { ResizableSeparator } from './ResizableSeparator'

type LoadedDiffContents = NonNullable<Extract<GitDiffContentsState, { status: 'loaded' }>['contents']>

interface RenderedDiffFindResult {
  matchCount: number
  errorMessage: string | null
  oldMatchCount: number
  newMatchCount: number
}

interface GitDiffRenderedViewerProps {
  fileKey: string
  contentsState: GitDiffContentsState
  rawPatch?: string
  splitRatio: number
  onChangeSplitRatio: (nextRatio: number) => void
  theme: ThemeMode
  documentPath?: string
  isActive: boolean
  isShortcutDisabled: boolean
  findControl?: PaneFindControl
}

const RENDERED_SPLIT_BOUNDS: RangeBounds = {
  min: MIN_SPLIT_RATIO,
  max: MAX_SPLIT_RATIO,
  defaultValue: DEFAULT_SPLIT_RATIO
}

const FRONTMATTER_STATUS_LABEL: Record<FrontmatterDiffEntry['status'], string> = {
  added: '추가',
  removed: '삭제',
  modified: '수정'
}

function isRenderedContentSearchable(
  isFindActive: boolean,
  query: string,
  contents: LoadedDiffContents | null
): contents is LoadedDiffContents {
  return isFindActive && query.length > 0 && contents !== null && !contents.isBinary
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
  loadedContents: LoadedDiffContents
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
          bounds={RENDERED_SPLIT_BOUNDS}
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

/**
 * Markdown rendered Diff viewer with dual previews, collapsible frontmatter diff card,
 * change-block navigation, scroll sync, and its own dual-pane Find Bar adapter.
 */
export function GitDiffRenderedViewer({
  fileKey,
  contentsState,
  rawPatch,
  splitRatio,
  onChangeSplitRatio,
  theme,
  documentPath,
  isActive,
  isShortcutDisabled,
  findControl
}: GitDiffRenderedViewerProps) {
  const renderedSplitRef = useRef<HTMLDivElement | null>(null)
  const effectiveRatio = useMemo(
    () => clampToBounds(splitRatio, RENDERED_SPLIT_BOUNDS, 4),
    [splitRatio]
  )
  const loadedContents = contentsState.status === 'loaded' ? contentsState.contents : null

  const renderedAnalysis = useMemo(() => {
    if (!loadedContents || loadedContents.isBinary) {
      return null
    }
    return analyzeMarkdownRenderedDiff({
      oldContent: loadedContents.oldContent,
      newContent: loadedContents.newContent,
      rawPatch
    })
  }, [loadedContents, rawPatch])

  const readRenderedSelection = useCallback(() => {
    return inspectDomSingleLineSelection(
      renderedSplitRef.current,
      '.git-diff-rendered-pane-header, .document-find-bar'
    ).value
  }, [])

  const resolveRenderedMatches = useCallback(
    (criteria: DocumentFindCriteria, isFindActiveNow: boolean): RenderedDiffFindResult => {
      if (!isRenderedContentSearchable(isFindActiveNow, criteria.query, loadedContents)) {
        return { matchCount: 0, errorMessage: null, oldMatchCount: 0, newMatchCount: 0 }
      }
      const oldResult = resolveRenderedSideFind(loadedContents.oldContent, criteria)
      const newResult = resolveRenderedSideFind(loadedContents.newContent, criteria)
      const errorMessage = oldResult.errorMessage ?? newResult.errorMessage
      if (errorMessage) {
        return { matchCount: 0, errorMessage, oldMatchCount: 0, newMatchCount: 0 }
      }
      return {
        matchCount: oldResult.matchCount + newResult.matchCount,
        errorMessage: null,
        oldMatchCount: oldResult.matchCount,
        newMatchCount: newResult.matchCount
      }
    },
    [loadedContents]
  )

  const {
    isFindActive,
    criteria: findCriteria,
    matchResult: { oldMatchCount, newMatchCount },
    activeMatchIndex,
    scrollNonce: findScrollNonce,
    findBarProps
  } = usePaneFindSession({
    findControl,
    isActive,
    isShortcutDisabled,
    enableWindowShortcut: true,
    readSelection: readRenderedSelection,
    resolveMatches: resolveRenderedMatches
  })

  const { oldFindHighlight, newFindHighlight } = useMemo<{
    oldFindHighlight: DocumentFindHighlightQuery | null
    newFindHighlight: DocumentFindHighlightQuery | null
  }>(() => {
    if (!isRenderedContentSearchable(isFindActive, findCriteria.query, loadedContents)) {
      return { oldFindHighlight: null, newFindHighlight: null }
    }
    return {
      oldFindHighlight: buildRenderedPaneFindHighlight(
        loadedContents.oldContent,
        findCriteria,
        activeMatchIndex,
        0,
        oldMatchCount,
        findScrollNonce
      ),
      newFindHighlight: buildRenderedPaneFindHighlight(
        loadedContents.newContent,
        findCriteria,
        activeMatchIndex,
        oldMatchCount,
        newMatchCount,
        findScrollNonce
      )
    }
  }, [
    activeMatchIndex,
    findCriteria,
    findScrollNonce,
    isFindActive,
    loadedContents,
    newMatchCount,
    oldMatchCount
  ])

  return (
    <>
      {findBarProps && <DocumentFindBar {...findBarProps} />}
      {contentsState.status === 'loading' ? (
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
          onChangeSplitRatio={onChangeSplitRatio}
        />
      ) : null}
    </>
  )
}
