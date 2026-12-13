import { CSSProperties, SyntheticEvent, useCallback, useMemo } from 'react'
import type { ThemeMode } from '@shared/config'
import type { DocumentBufferSnapshot } from '@shared/documentBuffer'
import type { WorkspaceEntry } from '@shared/workspace'
import type { GitDiffRequest } from '@shared/git'
import type { OutlineActiveHeadingReport } from '../editor/outlineScrollSpy'
import type { SymbolNavigateRequest } from '../editor/symbolHoverDom'
import type { PaneJumpTarget } from '../stores/PaneNavigationCoordinator'
import {
  getPaneActiveTab,
  GitDiffViewMode,
  PaneState,
  SplitMode
} from '../stores/PaneTabStore'
import { getTabIdentityKey } from '../stores/tabDescriptor'
import { useVirtualTabRuntimeContext } from '../hooks/useVirtualTabRuntime'
import type { PaneFindControl } from '../hooks/usePaneFindSession'
import { DocumentEditor } from './DocumentEditor'
import {
  type GitDiffContentState,
  type GitDiffNavigationProps,
  GitDiffViewer
} from './GitDiffViewer'
import type { GitDiffContentsState } from '../stores/VirtualTabRuntime'
import { type SnapshotContentState, SnapshotViewer } from './SnapshotViewer'
import {
  allowWikiTabDragOver,
  handleTabMoveDrop,
  type TabDragUiState,
  type TabDropMoveOptions
} from '../stores/tabDragDrop'
import { isPaneTabTriggerTarget, type PaneInteractionActions, PaneTabBar } from './PaneTabBar'

interface PaneViewProps {
  pane: PaneState
  splitMode: SplitMode
  isActivePane: boolean
  flexRatio?: number
  theme: ThemeMode
  autoSave: boolean
  jumpTarget?: PaneJumpTarget | null
  isShortcutDisabled?: boolean
  workspaceMarkdownFiles?: readonly WorkspaceEntry[]
  buffers: DocumentBufferSnapshot
  getDiffNavigation?: (request: GitDiffRequest) => GitDiffNavigationProps | undefined
  diffSplitRatio?: number
  onChangeDiffSplitRatio?: (nextRatio: number) => void
  dragState: TabDragUiState
  history?: { canGoBack: boolean; canGoForward: boolean }
  findControl?: PaneFindControl
  onActiveHeadingChange?: (report: OutlineActiveHeadingReport) => void
  actions: PaneInteractionActions
}

const LOADING_DIFF_STATE: GitDiffContentState = { status: 'loading' }
const LOADING_DIFF_CONTENTS_STATE: GitDiffContentsState = { status: 'loading' }
const LOADING_SNAPSHOT_STATE: SnapshotContentState = { status: 'loading' }

export function PaneView({
  pane,
  splitMode,
  isActivePane,
  flexRatio,
  theme,
  autoSave,
  jumpTarget = null,
  isShortcutDisabled = false,
  workspaceMarkdownFiles,
  buffers,
  getDiffNavigation,
  diffSplitRatio,
  onChangeDiffSplitRatio,
  dragState,
  history,
  findControl,
  onActiveHeadingChange,
  actions
}: PaneViewProps) {
  const virtualTabs = useVirtualTabRuntimeContext()
  const activeTab = getPaneActiveTab(pane)
  const activeTabKey = activeTab ? getTabIdentityKey(activeTab) : null
  const activeBuffer =
    activeTab?.kind === 'document' ? (buffers[activeTab.bufferKey] ?? null) : null
  const activeDiffState =
    activeTab?.kind === 'diff' && activeTabKey
      ? (virtualTabs.diffsByKey[activeTabKey] ?? LOADING_DIFF_STATE)
      : null
  const activeDiffContentsState =
    activeTab?.kind === 'diff' && activeTabKey
      ? (virtualTabs.diffContentsByKey[activeTabKey] ?? LOADING_DIFF_CONTENTS_STATE)
      : undefined
  const activeDiffDocumentPath =
    activeTab?.kind === 'diff'
      ? virtualTabs.resolveDiffDocumentPath?.(activeTab.diff.request.path)
      : undefined
  const activeSnapshotState =
    activeTab?.kind === 'snapshot' && activeTabKey
      ? (virtualTabs.snapshotsByKey[activeTabKey] ?? LOADING_SNAPSHOT_STATE)
      : null
  const activeTabId = activeTab?.id ?? null
  const activeDiffTabId = activeTab?.kind === 'diff' ? activeTab.id : null
  const handleChangeDiffViewMode = useCallback(
    (nextMode: GitDiffViewMode) => {
      if (activeDiffTabId) {
        actions.onChangeDiffViewMode(pane.id, activeDiffTabId, nextMode)
      }
    },
    [actions.onChangeDiffViewMode, pane.id, activeDiffTabId]
  )
  const symbolHandlers = useMemo(() => {
    const bind = (
      handler:
        | ((paneId: PaneState['id'], tabId: string, req: SymbolNavigateRequest) => void)
        | undefined
    ) =>
      handler && activeTabId
        ? (req: SymbolNavigateRequest) => handler(pane.id, activeTabId, req)
        : undefined
    return {
      onSymbolNavigate: bind(actions.onSymbolNavigate),
      onSymbolContextMenu: bind(actions.onSymbolContextMenu),
      onFindReferences: bind(actions.onFindReferences)
    }
  }, [
    actions.onFindReferences,
    actions.onSymbolContextMenu,
    actions.onSymbolNavigate,
    activeTabId,
    pane.id
  ])
  const diffNavigation = useMemo(
    () => (activeTab?.kind === 'diff' ? getDiffNavigation?.(activeTab.diff.request) : undefined),
    [activeTab, getDiffNavigation]
  )
  const activeJumpTarget =
    activeTab && jumpTarget && jumpTarget.paneId === pane.id && jumpTarget.tabId === activeTab.id
      ? jumpTarget
      : null
  const canMoveToSplit = !(splitMode === 'single' && pane.tabs.length <= 1)
  const paneStyle: CSSProperties | undefined =
    flexRatio !== undefined ? { flex: `${flexRatio} 1 0%` } : undefined
  const handlePaneFocusEvent = (event: SyntheticEvent): void => {
    if (!isPaneTabTriggerTarget(event.target)) {
      actions.onFocusPane(pane.id)
    }
  }

  const paneDropOptions: TabDropMoveOptions = {
    canAcceptExternal: pane.tabs.length === 0,
    ignoreSamePane: true
  }

  return (
    <section
      className={`workspace-pane${isActivePane ? ' is-active-pane' : ''}`}
      data-testid={`pane-${pane.id}`}
      aria-label={pane.id === 'primary' ? '주 편집기 영역' : '보조 편집기 영역'}
      style={paneStyle}
      onMouseDown={handlePaneFocusEvent}
      onFocusCapture={handlePaneFocusEvent}
      onDragOver={(event) => allowWikiTabDragOver(event, dragState, pane.id, paneDropOptions)}
      onDrop={(event) => handleTabMoveDrop(event, dragState, pane.id, actions, paneDropOptions)}
    >
      {pane.tabs.length > 0 && (
        <PaneTabBar
          paneId={pane.id}
          tabs={pane.tabs}
          activeTabId={pane.activeTabId}
          canMoveToSplit={canMoveToSplit}
          buffers={buffers}
          dragState={dragState}
          history={history}
          actions={actions}
        />
      )}

      {activeTab?.kind === 'diff' && activeDiffState ? (
        <GitDiffViewer
          request={activeTab.diff.request}
          viewMode={activeTab.diff.viewMode}
          state={activeDiffState}
          contentsState={activeDiffContentsState}
          theme={theme}
          documentPath={activeDiffDocumentPath}
          splitRatio={diffSplitRatio}
          onChangeSplitRatio={onChangeDiffSplitRatio}
          isActive={isActivePane}
          isShortcutDisabled={isShortcutDisabled}
          findControl={findControl}
          onChangeViewMode={handleChangeDiffViewMode}
          onOpenFile={virtualTabs.openDiffTargetFile}
          {...symbolHandlers}
          navigation={diffNavigation}
          jumpRequest={activeJumpTarget?.kind === 'diff' ? activeJumpTarget.request : null}
        />
      ) : activeTab?.kind === 'snapshot' && activeSnapshotState ? (
        <SnapshotViewer
          key={activeTab.id}
          request={activeTab.snapshot.request}
          state={activeSnapshotState}
          scrollTop={activeTab.snapshot.scrollTop}
          jumpRequest={activeJumpTarget?.kind === 'snapshot' ? activeJumpTarget.request : null}
          isActive={isActivePane}
          isShortcutDisabled={isShortcutDisabled}
          findControl={findControl}
          onScrollTopChange={(nextScrollTop) =>
            actions.onUpdateSnapshotScrollTop?.(pane.id, activeTab.id, nextScrollTop)
          }
          onOpenLocalFile={virtualTabs.openSnapshotTargetFile}
          {...symbolHandlers}
        />
      ) : activeTab?.kind === 'document' && activeBuffer ? (
        <DocumentEditor
          key={activeTab.id}
          document={activeBuffer}
          tab={activeTab}
          theme={theme}
          autoSave={autoSave}
          scrollRequest={activeJumpTarget?.kind === 'outline' ? activeJumpTarget.request : null}
          searchJumpRequest={
            activeJumpTarget?.kind === 'document-search' ? activeJumpTarget.request : null
          }
          isActive={isActivePane}
          isShortcutDisabled={isShortcutDisabled}
          workspaceMarkdownFiles={workspaceMarkdownFiles}
          findControl={findControl}
          onChangeContent={(nextContent) => actions.onChangeContent(activeBuffer.key, nextContent)}
          onSave={() => actions.onSaveBuffer(activeBuffer.key)}
          onChangeEncoding={(nextEncoding) =>
            actions.onChangeEncoding?.(activeBuffer.key, nextEncoding)
          }
          onReopenWithEncoding={(targetEncoding) =>
            actions.onReopenWithEncoding?.(activeBuffer.key, targetEncoding)
          }
          onUpdateViewState={(patch) => actions.onUpdateTabViewState(pane.id, activeTab.id, patch)}
          onNavigateLink={(href) => actions.onNavigateLink?.(pane.id, activeTab.id, href)}
          {...symbolHandlers}
          onActiveHeadingChange={
            onActiveHeadingChange
              ? (update) =>
                  onActiveHeadingChange({
                    context: {
                      paneId: pane.id,
                      tabId: activeTab.id,
                      mode: update.mode
                    },
                    headingIndex: update.headingIndex,
                    isUserScroll: update.isUserScroll
                  })
              : undefined
          }
        />
      ) : (
        <section className="workspace-placeholder">
          {pane.id === 'primary' ? (
            <>
              <p>마크다운 위키 에디터 준비 완료</p>
              <p className="workspace-placeholder-hint">
                폴더를 열어 문서를 선택하거나, 설정에서 config.json을 직접 편집할 수 있습니다.
              </p>
            </>
          ) : (
            <>
              <p>보조 분할 영역</p>
              <p className="workspace-placeholder-hint">
                탭을 이 영역으로 드래그하거나 탭 메뉴에서 분할 열기를 선택하세요.
              </p>
            </>
          )}
        </section>
      )}
    </section>
  )
}
