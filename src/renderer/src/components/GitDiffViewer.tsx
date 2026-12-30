import {
  memo,
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useMemo,
  useRef,
  useState
} from 'react'
import type { ThemeMode } from '@shared/config'
import type { GitDiffRequest } from '@shared/git'
import { isMarkdownFileName } from '@shared/workspace'
import { DEFAULT_SPLIT_RATIO } from '@shared/window'
import type { SymbolNavigateRequest } from '../editor/symbolHoverDom'
import {
  type PaneFindControl,
  readPaneControlSelection,
  useLocalPaneFindControl,
  useStandaloneFindShortcut
} from '../hooks/usePaneFindSession'
import {
  type GitDiffViewMode,
  sanitizeDiffViewMode
} from '../stores/PaneTabStore'
import type { GitDiffContentsState } from '../stores/VirtualTabRuntime'
import {
  formatGitDiffTabKey,
  formatGitFileLabel,
  getGitDiffContextLabel,
  getGitFileBadgeModifier
} from '../utils/gitFilePresentation'
import { GitDiffRenderedViewer } from './GitDiffRenderedViewer'
import {
  type DiffJumpRequest,
  type GitDiffContentState,
  GitDiffSourceViewer
} from './GitDiffSourceViewer'

export type { DiffJumpRequest, GitDiffContentState }

export interface GitDiffNavigationProps {
  /** 1-based index of the current file in the navigation list */
  currentIndex: number
  totalCount: number
  onPrevFile: () => void
  onNextFile: () => void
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
  const sourceKeyDownHandlerRef = useRef<
    ((event: ReactKeyboardEvent<HTMLElement>) => void) | null
  >(null)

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

  const localFindControl = useLocalPaneFindControl()
  const effectiveFindControl = findControl ?? localFindControl
  const readActiveSelection = useCallback(
    () => readPaneControlSelection(effectiveFindControl),
    [effectiveFindControl]
  )
  useStandaloneFindShortcut({
    enabled: !findControl,
    isActive: isActive && !isShortcutDisabled,
    onOpen: localFindControl.onOpen,
    readSelection: readActiveSelection
  })

  const loadedDiff = state.status === 'loaded' ? state.diff : null
  const displayFile = loadedDiff ?? request
  const isMarkdown = isMarkdownFileName(displayFile.path)
  const effectiveViewMode = sanitizeDiffViewMode(displayFile.path, viewMode)
  const displayPath = formatGitFileLabel(displayFile)
  const contextLabel = getGitDiffContextLabel(request)
  const canOpenFile = loadedDiff?.existsInWorkspace === true && displayFile.status !== 'D'
  const fileKey = useMemo(() => formatGitDiffTabKey(request), [request])
  const isTruncated =
    effectiveViewMode === 'rendered'
      ? contentsState.status === 'loaded' && contentsState.contents?.isTruncated === true
      : loadedDiff?.isTruncated === true

  const handleViewerKeyDown = useCallback((event: ReactKeyboardEvent<HTMLElement>) => {
    sourceKeyDownHandlerRef.current?.(event)
  }, [])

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

      {isTruncated && (
        <div className="git-diff-warning-banner" role="status">
          1MB를 초과하는 대용량 Diff이므로 앞부분 1MB만 표시합니다.
        </div>
      )}

      <div className="viewer-body-container">
        {effectiveViewMode === 'rendered' ? (
          <GitDiffRenderedViewer
            fileKey={fileKey}
            contentsState={contentsState}
            rawPatch={loadedDiff?.rawPatch}
            splitRatio={activeSplitRatio}
            onChangeSplitRatio={handleChangeSplitRatio}
            theme={theme}
            documentPath={documentPath}
            isActive={isActive}
            isShortcutDisabled={isShortcutDisabled}
            findControl={effectiveFindControl}
          />
        ) : (
          <GitDiffSourceViewer
            filePath={displayFile.path}
            fileKey={fileKey}
            mode={effectiveViewMode}
            diffState={state}
            splitRatio={activeSplitRatio}
            onChangeSplitRatio={handleChangeSplitRatio}
            isActive={isActive}
            isShortcutDisabled={isShortcutDisabled}
            findControl={effectiveFindControl}
            onSymbolNavigate={onSymbolNavigate}
            onSymbolContextMenu={onSymbolContextMenu}
            onFindReferences={onFindReferences}
            jumpRequest={jumpRequest}
            keyDownHandlerRef={sourceKeyDownHandlerRef}
          />
        )}
      </div>
    </section>
  )
}

export const GitDiffViewer = memo(GitDiffViewerInner, areGitDiffViewerPropsEqual)
