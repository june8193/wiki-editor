import {
  type KeyboardEvent as ReactKeyboardEvent,
  type MutableRefObject,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import type { GitFileDiff } from '@shared/git'
import type { CompiledSearchMatcher } from '@shared/search'
import {
  DEFAULT_SPLIT_RATIO,
  MAX_SPLIT_RATIO,
  MIN_SPLIT_RATIO,
  roundSplitRatio
} from '@shared/window'
import type { CodeParser } from '../editor/codeBlockHighlight'
import { isSymbolSupportedFile } from '../editor/codeSymbolExtractor'
import {
  type DocumentFindCriteria,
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
import { useCodeLanguageParser } from '../hooks/useCodeLanguageParser'
import { useDiffVirtualScroll } from '../hooks/useDiffVirtualScroll'
import { type PaneFindControl, usePaneFindSession } from '../hooks/usePaneFindSession'
import {
  type GetLineInteractionProps,
  type LineInteractionProps,
  useLineSymbolHover
} from '../hooks/useSymbolHoverCleanup'
import { clampToBounds, type RangeBounds } from '../hooks/useViewportBounds'
import {
  buildInlineDiffRows,
  buildSideBySideDiffRows,
  parseUnifiedDiff,
  type UnifiedDiffSideCell
} from '../utils/unifiedDiff'
import { DocumentFindBar } from './DocumentFindBar'
import { ResizableSeparator } from './ResizableSeparator'

export type SourceDiffViewMode = 'side-by-side' | 'inline'

export type GitDiffContentState =
  | { status: 'loading' }
  | { status: 'loaded'; diff: GitFileDiff }
  | { status: 'error'; errorMessage: string }

export interface DiffJumpRequest {
  lineNumber: number
  side?: 'old' | 'new'
  nonce: number
}

interface SourceDiffFindMatch {
  rowIndex: number
  side: 'old' | 'new'
  start: number
  end: number
}

interface GitDiffSourceViewerProps {
  filePath: string
  fileKey: string
  mode: SourceDiffViewMode
  diffState: GitDiffContentState
  splitRatio: number
  onChangeSplitRatio: (nextRatio: number) => void
  isActive: boolean
  isShortcutDisabled: boolean
  findControl?: PaneFindControl
  onSymbolNavigate?: (request: SymbolNavigateRequest) => void
  onSymbolContextMenu?: (request: SymbolNavigateRequest) => void
  onFindReferences?: (request: SymbolNavigateRequest) => void
  jumpRequest: DiffJumpRequest | null
  keyDownHandlerRef?: MutableRefObject<((event: ReactKeyboardEvent<HTMLElement>) => void) | null>
}

const DIFF_ROW_TYPE_CLASS: Record<UnifiedDiffSideCell['type'], string> = {
  context: '',
  delete: ' is-delete',
  add: ' is-add',
  note: ' is-note'
}

const DIFF_GUTTER_WIDTH_PX = 48
const DIFF_MIN_CODE_WIDTH_PX = 60
const DIFF_MIN_SIDE_WIDTH_PX = DIFF_GUTTER_WIDTH_PX + DIFF_MIN_CODE_WIDTH_PX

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
  renderRow: (row: TRow, idx: number) => ReactNode
}) {
  return (
    <tbody>
      {isVirtualized && <DiffSpacerRow height={topSpacerHeight} colSpan={colSpan} />}
      {rows.map((row, offset) => {
        const idx = isVirtualized ? startIndex + offset : offset
        return renderRow(row, idx)
      })}
      {isVirtualized && <DiffSpacerRow height={bottomSpacerHeight} colSpan={colSpan} />}
    </tbody>
  )
}

/**
 * Source patch Diff viewer supporting `'side-by-side'` and `'inline'` modes with
 * virtual scroll, syntax highlighting, symbol navigation, and its own Find Bar adapter.
 */
export function GitDiffSourceViewer({
  filePath,
  fileKey,
  mode,
  diffState,
  splitRatio,
  onChangeSplitRatio,
  isActive,
  isShortcutDisabled,
  findControl,
  onSymbolNavigate,
  onSymbolContextMenu,
  onFindReferences,
  jumpRequest,
  keyDownHandlerRef
}: GitDiffSourceViewerProps) {
  const [observedScrollElement, setObservedScrollElement] = useState<HTMLDivElement | null>(null)
  const [tableWidth, setTableWidth] = useState(0)
  const [highlightedRowIndex, setHighlightedRowIndex] = useState<number | null>(null)
  const scrollElementRef = useRef<HTMLDivElement | null>(null)
  const tableRef = useRef<HTMLTableElement | null>(null)

  const { effectiveRatio, leftCodeWidth, rightCodeWidth } = useMemo(
    () => getDiffSplitColumnWidths(splitRatio, tableWidth),
    [splitRatio, tableWidth]
  )
  const splitBounds = useMemo(() => getDiffSplitRatioBounds(tableWidth), [tableWidth])
  const loadedDiff = diffState.status === 'loaded' ? diffState.diff : null

  const activeSyntaxParser = useCodeLanguageParser(filePath)
  const parsed = useMemo(
    () => (loadedDiff && !loadedDiff.isBinary ? parseUnifiedDiff(loadedDiff.rawPatch) : null),
    [loadedDiff]
  )
  const sideBySideRows = useMemo(
    () => (parsed && mode === 'side-by-side' ? buildSideBySideDiffRows(parsed) : []),
    [parsed, mode]
  )
  const inlineRows = useMemo(
    () => (parsed && mode === 'inline' ? buildInlineDiffRows(parsed) : []),
    [parsed, mode]
  )
  const totalRows = mode === 'side-by-side' ? sideBySideRows.length : inlineRows.length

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
    viewMode: mode,
    patchIdentity: parsed,
    layoutKey: mode === 'side-by-side' ? effectiveRatio : undefined
  })

  const isSymbolNavEnabled = isSymbolSupportedFile(filePath) && activeSyntaxParser !== null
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
    if (!keyDownHandlerRef) {
      return
    }
    keyDownHandlerRef.current = handleViewerKeyDown
    return () => {
      if (keyDownHandlerRef.current === handleViewerKeyDown) {
        keyDownHandlerRef.current = null
      }
    }
  }, [handleViewerKeyDown, keyDownHandlerRef])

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
      mode === 'side-by-side'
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
  }, [jumpRequest, totalRows, mode, sideBySideRows, inlineRows, scrollToRowIndex])

  const combinedScrollRef = useCallback(
    (element: HTMLDivElement | null) => {
      scrollElementRef.current = element
      setObservedScrollElement(element)
      scrollContainerRef(element)
    },
    [scrollContainerRef]
  )

  useEffect(() => {
    if (mode !== 'side-by-side' || !observedScrollElement) {
      setTableWidth(0)
      return
    }

    const syncWidth = () => {
      const nextWidth = measureScrollTableWidth(observedScrollElement)
      setTableWidth((prev) => (prev === nextWidth ? prev : nextWidth))
    }

    syncWidth()

    const observer = new ResizeObserver(() => {
      syncWidth()
    })
    observer.observe(observedScrollElement)
    return () => {
      observer.disconnect()
    }
  }, [observedScrollElement, mode])

  const computeSourceMatches = useCallback(
    (matcher: CompiledSearchMatcher): SourceDiffFindMatch[] => {
      const results: SourceDiffFindMatch[] = []
      if (mode === 'side-by-side') {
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
    [mode, sideBySideRows, inlineRows]
  )

  const readSourceSelection = useCallback(() => {
    return inspectDomSingleLineSelection(
      scrollElementRef.current,
      '.git-diff-gutter, .git-diff-marker, .git-diff-hunk-row, .document-find-bar'
    ).value
  }, [])

  const resolveSourceMatches = useCallback(
    (criteria: DocumentFindCriteria, isFindActiveNow: boolean) =>
      compileViewerFindMatches(isFindActiveNow, criteria, computeSourceMatches),
    [computeSourceMatches]
  )

  const handleScrollToSourceMatch = useCallback(
    (activeIdx: number, result: { matches: SourceDiffFindMatch[] }) => {
      const activeMatch = result.matches[activeIdx]
      if (!activeMatch) return
      scrollToRowIndex(activeMatch.rowIndex)
      scrollActiveViewerMatchIntoView(scrollElementRef.current)
    },
    [scrollToRowIndex]
  )

  const {
    matchResult: { matches: findMatches },
    activeMatchIndex,
    findBarProps
  } = usePaneFindSession({
    findControl,
    isActive,
    isShortcutDisabled,
    enableWindowShortcut: true,
    readSelection: readSourceSelection,
    resolveMatches: resolveSourceMatches,
    onScrollToMatch: handleScrollToSourceMatch
  })

  const findHighlightsByCell = useMemo(
    () => groupFindHighlightsByKey(findMatches, activeMatchIndex, (m) => `${m.rowIndex}:${m.side}`),
    [findMatches, activeMatchIndex]
  )
  const visibleSideBySideRows = isVirtualized
    ? sideBySideRows.slice(startIndex, endIndex)
    : sideBySideRows
  const visibleInlineRows = isVirtualized ? inlineRows.slice(startIndex, endIndex) : inlineRows

  return (
    <>
      {findBarProps && <DocumentFindBar {...findBarProps} />}
      {diffState.status === 'loading' ? (
        <div className="git-diff-empty-state">Diff 불러오는 중...</div>
      ) : diffState.status === 'error' ? (
        <div className="git-diff-empty-state is-error" role="alert">
          {diffState.errorMessage}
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
            data-testid={mode === 'side-by-side' ? 'diff-side-by-side' : 'diff-inline'}
          >
            {mode === 'side-by-side' ? (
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
                  renderRow={(row, idx) =>
                    row.kind === 'hunk' ? (
                      <tr
                        key={`hunk-${idx}`}
                        data-row-index={idx}
                        className="git-diff-hunk-row"
                      >
                        <td colSpan={4} className="git-diff-hunk-cell">
                          {row.header}
                        </td>
                      </tr>
                    ) : (
                      <tr
                        key={`row-${idx}`}
                        data-row-index={idx}
                        className={`git-diff-row${highlightedRowIndex === idx ? ' is-jump-highlight' : ''}`}
                      >
                        <SideCell
                          cell={row.oldCell}
                          side="old"
                          filePath={filePath}
                          syntaxParser={activeSyntaxParser}
                          hoveredSymbol={hoveredSymbol}
                          findHighlights={findHighlightsByCell.get(`${idx}:old`)}
                          getLineInteractionProps={getLineInteractionProps}
                        />
                        <SideCell
                          cell={row.newCell}
                          side="new"
                          filePath={filePath}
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
                  renderRow={(row, idx) => {
                    if (row.kind === 'hunk') {
                      return (
                        <tr
                          key={`hunk-${idx}`}
                          data-row-index={idx}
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
                        data-row-index={idx}
                        className={`git-diff-row${DIFF_ROW_TYPE_CLASS[row.lineType]}${highlightedRowIndex === idx ? ' is-jump-highlight' : ''}`}
                      >
                        <td className="git-diff-gutter">{row.oldLineNumber ?? ''}</td>
                        <td className="git-diff-gutter">{row.newLineNumber ?? ''}</td>
                        <td className="git-diff-code">
                          <DiffCodeContent
                            marker={row.marker}
                            line={{
                              lineText: row.content,
                              filePath,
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
          {mode === 'side-by-side' && (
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
              onChange={onChangeSplitRatio}
            />
          )}
        </div>
      )}
    </>
  )
}
