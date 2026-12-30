import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { AppMenuCommand, MainMenuAction, WikiApi } from '@shared/ipc'
import { getGitChangedCount, type GitDiffRequest } from '@shared/git'
import type { WorkspaceSearchFileResult, WorkspaceSearchLineMatch } from '@shared/search'
import {
  filterTopLevelWorkspaceEntries,
  formatAbsoluteEntryPath,
  formatRelativeEntryPath,
  isFavoriteWorkspacePath,
  type WorkspaceEntry
} from '@shared/workspace'
import { useConfigController } from '../hooks/useConfigController'
import { useCompareSession } from '../hooks/useCompareSession'
import { VirtualTabRuntimeProvider } from '../hooks/useVirtualTabRuntime'
import { useWorkspaceImageTransfer } from '../hooks/useEditorImageTransfer'
import { useEditorWorkspace } from '../hooks/useEditorWorkspace'
import { MainWindowSession } from '../stores/MainWindowSession'
import { useWikiApi } from '../hooks/useWikiApi'
import { useWindowTitle } from '../hooks/useWindowTitle'
import {
  clampToBounds,
  computeDynamicBounds,
  useViewportSize,
  type DynamicBoundsSpec
} from '../hooks/useViewportBounds'
import { useTerminalSession } from '../hooks/useTerminalSession'
import { useAppUpdate } from '../hooks/useAppUpdate'
import { useWorkspaceSearch } from '../hooks/useWorkspaceSearch'
import { useWorkspaceTree } from '../hooks/useWorkspaceTree'
import {
  isNewTerminalShortcut,
  isTerminalToggleShortcut
} from '../utils/terminalShortcuts'
import {
  isEventOutsideShell,
  isKeyboardEventComposing,
  isWorkspaceSearchShortcut,
  type SearchFocusRequest
} from '../utils/workspaceSearch'
import { ActivityBar, type LeftSidebarView } from './ActivityBar'
import { getOrderedVisibleCompareFiles } from '../stores/CompareSession'
import {
  EditorWindowFrame,
  useWindowFrame,
  type WindowFrameFrontmatterContext,
  WindowFrameProvider
} from './EditorWindowFrame'
import { CompareSidebarPanel } from './CompareSidebarPanel'
import { formatGitRepoCopyPath, type GitCopyPathMode } from '../utils/gitFilePresentation'
import type { GitDiffNavigationProps } from './GitDiffViewer'
import { type EntryPathCopyMode, FolderTreeSidebar } from './FolderTreeSidebar'
import { FrontmatterFilterBar } from './FrontmatterFilterBar'
import { GitSidebarPanel } from './GitSidebarPanel'
import { ManualModal } from './ManualModal'
import manualMarkdown from '../../../../docs/manual.md?raw'
import type { PaneInteractionActions } from './PaneTabBar'
import { SearchSidebarPanel } from './SearchSidebarPanel'
import { SettingsPanel } from './SettingsPanel'
import { ResizableSeparator } from './ResizableSeparator'
import { TerminalPanel } from './TerminalPanel'
import { TitleBar, type TitleBarMenuGroup } from './TitleBar'
import { UpdateBanner } from './UpdateBanner'
import { WorkspaceView } from './WorkspaceView'
import { toErrorMessage } from '@shared/errors'

const LEFT_SIDEBAR_DEFAULT_WIDTH = 260
const LEFT_SIDEBAR_BOUNDS_SPEC: DynamicBoundsSpec = {
  min: 180,
  maxCap: 600,
  viewportRatio: 0.5,
  defaultValue: LEFT_SIDEBAR_DEFAULT_WIDTH
}

interface LeftSidebarState {
  activeView: LeftSidebarView
  isCollapsed: boolean
  width: number
}

function selectLeftSidebarView(
  prev: LeftSidebarState,
  view: LeftSidebarView
): LeftSidebarState {
  if (!prev.isCollapsed && prev.activeView === view) {
    return { ...prev, isCollapsed: true }
  }
  return { ...prev, activeView: view, isCollapsed: false }
}

function transitionWorkspaceSidebarToExplorer(prev: LeftSidebarState): LeftSidebarState {
  return prev.activeView === 'workspace' && !prev.isCollapsed
    ? { ...prev, activeView: 'explorer', isCollapsed: false }
    : prev
}

async function writeTextToClipboard(wikiApi: WikiApi, text: string): Promise<void> {
  if (wikiApi.clipboard?.writeText) {
    await wikiApi.clipboard.writeText(text)
    return
  }
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text)
    return
  }
  throw new Error('클립보드를 사용할 수 없습니다.')
}

/**
 * Main window shell owning workspace opening and watching, activity bar, left sidebar views,
 * Git panel integration, application menu bar commands, and settings panel alongside the pane workspace.
 */
export function MainAppShell() {
  return (
    <WindowFrameProvider>
      <MainAppShellContent />
    </WindowFrameProvider>
  )
}

function MainAppShellContent() {
  const wikiApi = useWikiApi()
  const frame = useWindowFrame()
  const {
    shellRef,
    reportErrorBanner,
    setPendingDialog,
    isDialogOpenRef,
    confirmCloseDirtyTab,
    requestUnsavedChanges,
    requestConfirm,
    isDialogOpen,
    closeSchemaModal,
    isFrameModalOpen
  } = frame
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false)
  const [isManualOpen, setIsManualOpen] = useState<boolean>(false)
  const [leftSidebar, setLeftSidebar] = useState<LeftSidebarState>({
    activeView: 'workspace',
    isCollapsed: false,
    width: LEFT_SIDEBAR_DEFAULT_WIDTH
  })
  const [searchFocusRequest, setSearchFocusRequest] = useState<SearchFocusRequest | null>(null)

  const searchFocusNonceRef = useRef<number>(0)
  const leftSidebarRef = useRef<LeftSidebarState>(leftSidebar)
  leftSidebarRef.current = leftSidebar

  const sessionRef = useRef<MainWindowSession | null>(null)
  if (!sessionRef.current) {
    sessionRef.current = new MainWindowSession({
      wikiApi,
      confirm: {
        confirmAction: requestConfirm,
        confirmUnsavedChanges: requestUnsavedChanges,
        confirmCloseDirtyTab,
        isDialogOpen: () => isDialogOpenRef.current
      },
      ui: {
        reportError: reportErrorBanner,
        onEnterExplorerView: (reason) => {
          setLeftSidebar((prev) =>
            reason === 'startup'
              ? { ...prev, activeView: 'explorer', isCollapsed: false }
              : transitionWorkspaceSidebarToExplorer(prev)
          )
        }
      }
    })
  }
  const session = sessionRef.current
  const { workspaceLifecycle } = session

  const sessionSnapshot = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
    session.getSnapshot
  )
  const gitSnapshot = useSyncExternalStore(
    session.git.subscribe,
    session.git.getSnapshot,
    session.git.getSnapshot
  )
  const virtualTabsSnapshot = useSyncExternalStore(
    session.virtualTabs.subscribe,
    session.virtualTabs.getSnapshot,
    session.virtualTabs.getSnapshot
  )
  const git = useMemo(
    () => ({
      panelState: gitSnapshot.panelState,
      isMutating: gitSnapshot.isMutating,
      actions: session.git.actions
    }),
    [gitSnapshot.isMutating, gitSnapshot.panelState, session.git.actions]
  )
  const closeStashDialog = session.git.actions.closeStashDialog
  const hasActiveModalDialog = isDialogOpen || git.panelState.stashDialogScope !== null
  const isAnyDialogOpen = session.isAnyDialogOpen

  const {
    config,
    configPath,
    toggleTheme,
    toggleAutoSave,
    toggleShowHeadingNumbers,
    toggleGitAutoFetch,
    setGitAutoFetchIntervalMs,
    toggleAutoCheckUpdates,
    setDefaultTerminalProfile,
    toggleFavoriteWorkspace,
    removeFavoriteWorkspace,
    removeRecentWorkspace
  } = useConfigController({
    onError: reportErrorBanner,
    onExternalConfigCommitted: session.refreshCleanConfig,
    onInitialConfigLoaded: session.handleInitialConfigLoaded
  })

  useEffect(() => {
    session.setRemoveRecentWorkspace(removeRecentWorkspace)
  }, [removeRecentWorkspace, session])

  useEffect(() => {
    session.setFrameDialogOpen(isDialogOpen)
  }, [isDialogOpen, session])

  useEffect(() => session.start(), [session])

  useEffect(() => {
    session.git.setAutoFetchConfig({
      enabled: config.gitAutoFetch,
      intervalMs: config.gitAutoFetchIntervalMs
    })
  }, [config.gitAutoFetch, config.gitAutoFetchIntervalMs, session])

  useEffect(() => {
    const syncVisibility = () => {
      session.git.setWindowVisible(document.visibilityState !== 'hidden')
    }
    const handleFocus = () => {
      session.git.onWindowFocus()
    }
    syncVisibility()
    document.addEventListener('visibilitychange', syncVisibility)
    window.addEventListener('focus', handleFocus)
    return () => {
      document.removeEventListener('visibilitychange', syncVisibility)
      window.removeEventListener('focus', handleFocus)
    }
  }, [session])

  const hasExternalModalOpen =
    git.panelState.stashDialogScope !== null || isSettingsOpen || isManualOpen
  const isEditorShortcutDisabled = isFrameModalOpen || hasExternalModalOpen
  const isEditorShortcutDisabledRef = useRef<boolean>(isEditorShortcutDisabled)
  isEditorShortcutDisabledRef.current = isEditorShortcutDisabled
  const editor = useEditorWorkspace({
    existingStores: session.editorStores,
    isAutoSavePaused: sessionSnapshot.isAutoSavePaused,
    isShortcutDisabled: isEditorShortcutDisabled,
    loadInitContext: session.loadInitContext,
    onError: reportErrorBanner,
    onConfirmCloseDirtyTab: confirmCloseDirtyTab,
    onConfirmAction: requestConfirm
  })

  const { width: windowWidth, height: windowHeight } = useViewportSize()
  const leftSidebarBounds = useMemo(
    () => computeDynamicBounds(windowWidth, LEFT_SIDEBAR_BOUNDS_SPEC),
    [windowWidth]
  )
  const leftSidebarWidth = clampToBounds(leftSidebar.width, leftSidebarBounds)

  useEffect(() => {
    setLeftSidebar((prev) =>
      prev.width === leftSidebarWidth ? prev : { ...prev, width: leftSidebarWidth }
    )
  }, [leftSidebarWidth])

  const focusSearchInput = useCallback((selectAll: boolean): void => {
    searchFocusNonceRef.current += 1
    setSearchFocusRequest({ nonce: searchFocusNonceRef.current, selectAll })
  }, [])

  const handleSelectLeftSidebarView = useCallback(
    (view: LeftSidebarView): void => {
      workspaceLifecycle.markUserSelectedSidebarView()
      const current = leftSidebarRef.current
      const next = selectLeftSidebarView(current, view)
      if (next.isCollapsed || next.activeView !== 'git') {
        closeStashDialog()
      }
      const willOpenSearch =
        view === 'search' && (current.isCollapsed || current.activeView !== 'search')
      setLeftSidebar(next)
      if (willOpenSearch) {
        focusSearchInput(false)
      }
    },
    [closeStashDialog, focusSearchInput, workspaceLifecycle]
  )

  useEffect(() => {
    const handleWindowKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || isEditorShortcutDisabledRef.current) {
        return
      }
      if (isEventOutsideShell(event.target, shellRef.current)) {
        return
      }
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        !isKeyboardEventComposing(event) &&
        event.key.toLowerCase() === 'o'
      ) {
        event.preventDefault()
        workspaceLifecycle.selectFolder()
        return
      }
      if (isTerminalToggleShortcut(event)) {
        event.preventDefault()
        terminalActionsRef.current.toggleTerminal()
        return
      }
      if (isNewTerminalShortcut(event)) {
        event.preventDefault()
        void terminalActionsRef.current.createNewTerminal()
        return
      }
      if (!isWorkspaceSearchShortcut(event)) {
        return
      }
      event.preventDefault()
      workspaceLifecycle.markUserSelectedSidebarView()
      setLeftSidebar((prev) =>
        prev.activeView === 'search' && !prev.isCollapsed
          ? prev
          : { ...prev, activeView: 'search', isCollapsed: false }
      )
      focusSearchInput(true)
    }

    window.addEventListener('keydown', handleWindowKeyDown)
    return () => {
      window.removeEventListener('keydown', handleWindowKeyDown)
    }
  }, [focusSearchInput, workspaceLifecycle])

  const handleResizeLeftSidebar = useCallback((nextWidth: number): void => {
    setLeftSidebar((prev) => (prev.width === nextWidth ? prev : { ...prev, width: nextWidth }))
  }, [])

  const menuHandlersRef = useRef<Record<AppMenuCommand, () => void>>({
    'open-folder': () => undefined,
    'toggle-theme': () => undefined,
    'toggle-settings': () => undefined,
    'open-manual': () => undefined,
    'toggle-terminal': () => undefined,
    'new-terminal': () => undefined
  })

  const {
    workspace,
    treeState,
    markdownFiles,
    setSelectedTreePath,
    toggleSelectTreePath,
    selectTreePathRange,
    resolveCreateParentDir,
    refreshTree,
    toggleDirectory,
    ensureExpanded,
    createEntry,
    renameEntry,
    moveEntries,
    deleteEntries
  } = useWorkspaceTree(session.tree)

  const activeWorkspaceRoot = workspace?.rootPath ?? null
  const windowTitle = useWindowTitle(
    workspaceLifecycle.loadInitContext,
    null,
    workspace?.name ?? null
  )
  const terminal = useTerminalSession({
    wikiApi,
    workspaceRootPath: activeWorkspaceRoot,
    windowHeight,
    defaultTerminalProfile: config.defaultTerminalProfile
  })
  const terminalActionsRef = useRef(terminal.actions)
  terminalActionsRef.current = terminal.actions

  const activeGitStatus =
    git.panelState.workspaceRootPath === activeWorkspaceRoot ? git.panelState.status : null
  const activeGitIsRepo = activeGitStatus?.isRepo ?? null

  const compare = useCompareSession({
    workspaceRootPath: activeWorkspaceRoot,
    isRepo: activeGitIsRepo,
    diffTabs: {
      openDiffTab: git.actions.openFileDiff,
      reconcileBranchCompareDiffTabs: editor.reconcileBranchCompareDiffTabs
    }
  })

  const closeGuard = session.closeGuard

  const { openWorkspaceFile, openConfigDocument } = editor

  const virtualTabs = useMemo(
    () => ({
      diffsByKey: virtualTabsSnapshot.diffsByKey,
      diffContentsByKey: virtualTabsSnapshot.diffContentsByKey,
      snapshotsByKey: virtualTabsSnapshot.snapshotsByKey,
      openDiffTargetFile: session.virtualTabs.openDiffTargetFile,
      resolveDiffDocumentPath: session.virtualTabs.resolveDiffDocumentPath,
      openSnapshotTargetFile: session.virtualTabs.openSnapshotTargetFile
    }),
    [
      session.virtualTabs,
      virtualTabsSnapshot.diffsByKey,
      virtualTabsSnapshot.diffContentsByKey,
      virtualTabsSnapshot.snapshotsByKey
    ]
  )

  const handleOpenFile = useCallback(
    (entry: WorkspaceEntry): void => {
      void openWorkspaceFile(entry)
    },
    [openWorkspaceFile]
  )
  const handleOpenSearchResultFile = useCallback(
    (file: WorkspaceSearchFileResult): void => {
      void openWorkspaceFile(file.path, undefined, file.name)
    },
    [openWorkspaceFile]
  )

  const handleOpenConfigEditor = useCallback((): void => {
    setIsSettingsOpen(false)
    void openConfigDocument()
  }, [openConfigDocument])

  menuHandlersRef.current = {
    'open-folder': workspaceLifecycle.selectFolder,
    'toggle-theme': toggleTheme,
    'toggle-settings': () => {
      closeSchemaModal()
      setIsManualOpen(false)
      setIsSettingsOpen((open) => !open)
    },
    'open-manual': () => {
      setIsSettingsOpen(false)
      closeSchemaModal()
      setIsManualOpen(true)
    },
    'toggle-terminal': terminal.actions.toggleTerminal,
    'new-terminal': () => {
      void terminal.actions.createNewTerminal()
    }
  }

  useEffect(() => {
    return wikiApi.menu.onCommand((command) => {
      if (isAnyDialogOpen()) {
        return
      }
      menuHandlersRef.current[command]?.()
    })
  }, [isAnyDialogOpen, wikiApi])

  const handleRequestDelete = useCallback(
    (entries: readonly WorkspaceEntry[]): void => {
      const targets = filterTopLevelWorkspaceEntries(entries)
      if (targets.length === 0) return

      const message =
        targets.length === 1
          ? `"${targets[0].name}"을(를) 삭제하시겠습니까?`
          : `선택한 ${targets.length}개 항목을 삭제하시겠습니까?`

      setPendingDialog({
        title: '항목 삭제',
        message,
        confirmLabel: '삭제 확인',
        confirmTone: 'danger',
        onConfirm: async () => {
          setPendingDialog(null)
          await deleteEntries(targets)
        }
      })
    },
    [deleteEntries, setPendingDialog]
  )

  const handleCopyEntryPath = useCallback(
    (entries: readonly WorkspaceEntry[], mode: EntryPathCopyMode): void => {
      if (entries.length === 0) return
      reportErrorBanner(null)
      const textToCopy = entries
        .map((entry) =>
          mode === 'relative'
            ? formatRelativeEntryPath(entry, workspace?.rootPath)
            : formatAbsoluteEntryPath(entry)
        )
        .join('\n')

      void writeTextToClipboard(wikiApi, textToCopy).catch((error: unknown) => {
        reportErrorBanner(toErrorMessage(error, '경로를 클립보드에 복사하지 못했습니다.'), error)
      })
    },
    [reportErrorBanner, wikiApi, workspace?.rootPath]
  )

  const handleCopyGitRepoPath = useCallback(
    (repoRelativePath: string, mode: GitCopyPathMode): void => {
      reportErrorBanner(null)
      const textToCopy = formatGitRepoCopyPath(
        repoRelativePath,
        mode,
        git.panelState.status?.repoRoot ?? null,
        workspace?.rootPath ?? null
      )
      void writeTextToClipboard(wikiApi, textToCopy).catch((error: unknown) => {
        reportErrorBanner(toErrorMessage(error, '경로를 클립보드에 복사하지 못했습니다.'), error)
      })
    },
    [git.panelState.status?.repoRoot, reportErrorBanner, wikiApi, workspace?.rootPath]
  )

  const handleReportImageError = useCallback(
    (title: string, error: unknown): void => {
      const detail = toErrorMessage(error, '')
      reportErrorBanner(detail ? `${title}: ${detail}` : title, error)
    },
    [reportErrorBanner]
  )

  const {
    setDraggingWorkspaceImagePaths,
    clearDraggingWorkspaceImage,
    imageTransferContextValue
  } = useWorkspaceImageTransfer(handleReportImageError)

  const orderedCompareFiles = useMemo(
    () =>
      compare.state.summary
        ? getOrderedVisibleCompareFiles(compare.state.summary.files, compare.state.fileFilter)
        : [],
    [compare.state.summary, compare.state.fileFilter]
  )
  const orderedCompareFilesRef = useRef(orderedCompareFiles)
  orderedCompareFilesRef.current = orderedCompareFiles
  const openCompareFileDiffRef = useRef(compare.actions.openCompareFileDiff)
  openCompareFileDiffRef.current = compare.actions.openCompareFileDiff
  const diffNavigationCacheRef = useRef<Map<string, GitDiffNavigationProps>>(new Map())

  const getDiffNavigation = useCallback(
    (request: GitDiffRequest): GitDiffNavigationProps | undefined => {
      if (
        request.kind !== 'branch-compare' ||
        !compare.state.summary ||
        compare.state.baseRef !== request.baseRef ||
        compare.state.compareRef !== request.compareRef ||
        compare.state.mode !== request.mode
      ) {
        return undefined
      }
      const index = orderedCompareFiles.findIndex(
        (file) => file.path === request.path && file.origPath === request.origPath
      )
      if (index < 0) {
        return undefined
      }
      const currentIndex = index + 1
      const totalCount = orderedCompareFiles.length
      const cacheKey = `${currentIndex}:${totalCount}`
      const cached = diffNavigationCacheRef.current.get(cacheKey)
      if (cached) {
        return cached
      }
      const nav: GitDiffNavigationProps = {
        currentIndex,
        totalCount,
        onPrevFile: () => {
          const prev = orderedCompareFilesRef.current[index - 1]
          if (prev) {
            openCompareFileDiffRef.current(prev)
          }
        },
        onNextFile: () => {
          const next = orderedCompareFilesRef.current[index + 1]
          if (next) {
            openCompareFileDiffRef.current(next)
          }
        }
      }
      diffNavigationCacheRef.current.set(cacheKey, nav)
      return nav
    },
    [
      orderedCompareFiles,
      compare.state.summary,
      compare.state.baseRef,
      compare.state.compareRef,
      compare.state.mode
    ]
  )

  const isCurrentWorkspaceFavorite =
    workspace !== null && isFavoriteWorkspacePath(config.favoriteWorkspaces, workspace.rootPath)
  const gitChangedCount = workspace?.rootPath ? getGitChangedCount(git.panelState.status) : 0
  const gitBehindCount =
    workspace?.rootPath && git.panelState.status?.isRepo ? git.panelState.status.behind : 0

  const nonSearchViewSlot =
    leftSidebar.isCollapsed || leftSidebar.activeView === 'search'
      ? null
      : leftSidebar.activeView === 'workspace'
        ? (
            <WorkspaceView
              workspace={workspace}
              isFavorite={isCurrentWorkspaceFavorite}
              favoriteWorkspaces={config.favoriteWorkspaces}
              recentWorkspaces={config.recentWorkspaces}
              onOpenFolder={workspaceLifecycle.selectFolder}
              onSwitchWorkspace={workspaceLifecycle.switchWorkspace}
              onOpenInNewWindow={workspaceLifecycle.openInNewWindow}
              onToggleFavorite={() => {
                if (workspace) {
                  toggleFavoriteWorkspace(workspace.rootPath, workspace.name)
                }
              }}
              onRemoveFavorite={removeFavoriteWorkspace}
            />
          )
        : leftSidebar.activeView === 'explorer'
          ? (
              <FolderTreeSidebar
                workspace={workspace}
                tree={treeState}
                activeFilePath={editor.activeFilePath}
                gitStatus={activeGitStatus}
                onSelectPath={setSelectedTreePath}
                onToggleSelectPath={toggleSelectTreePath}
                onSelectPathRange={selectTreePathRange}
                onToggleDirectory={toggleDirectory}
                onEnsureExpanded={ensureExpanded}
                onResolveCreateParentDir={resolveCreateParentDir}
                onOpenFile={handleOpenFile}
                onRefreshTree={() => void refreshTree()}
                onCreateEntry={createEntry}
                onRenameEntry={renameEntry}
                onMoveEntries={moveEntries}
                onRequestDelete={handleRequestDelete}
                onCopyEntryPath={handleCopyEntryPath}
                onDragStartWorkspaceImages={setDraggingWorkspaceImagePaths}
                onDragEndWorkspaceImage={clearDraggingWorkspaceImage}
              />
            )
          : leftSidebar.activeView === 'git'
            ? (
                <GitSidebarPanel
                  state={git.panelState}
                  actions={git.actions}
                  onCopyPath={handleCopyGitRepoPath}
                />
              )
            : (
                <CompareSidebarPanel
                  state={compare.state}
                  isRepo={activeGitIsRepo}
                  actions={compare.actions}
                  repoRoot={git.panelState.status?.repoRoot ?? null}
                  onCopyPath={handleCopyGitRepoPath}
                />
              )

  const renderLeftSidebarSlot = (frontmatter: WindowFrameFrontmatterContext) => (
    <MainLeftSidebar
      workspaceRootPath={workspace?.rootPath ?? null}
      sidebar={{
        activeView: leftSidebar.activeView,
        isCollapsed: leftSidebar.isCollapsed,
        width: leftSidebarWidth,
        bounds: leftSidebarBounds
      }}
      gitChangedCount={gitChangedCount}
      gitBehindCount={gitBehindCount}
      frontmatter={frontmatter}
      searchFocusRequest={searchFocusRequest}
      onSelectView={handleSelectLeftSidebarView}
      onResizeLeftSidebar={handleResizeLeftSidebar}
      onOpenSearchResultFile={handleOpenSearchResultFile}
      onOpenSearchLineMatch={(file, line, query, resultOptions) =>
        void editor.navigation.openSearchLineMatch(file, line, query, resultOptions)
      }
      nonSearchViewSlot={nonSearchViewSlot}
    />
  )

  const settingsPanelSlot = isSettingsOpen ? (
    <SettingsPanel
      theme={config.theme}
      autoSave={config.autoSave}
      gitAutoFetch={config.gitAutoFetch}
      gitAutoFetchIntervalMs={config.gitAutoFetchIntervalMs}
      autoCheckUpdates={config.autoCheckUpdates}
      defaultTerminalProfile={config.defaultTerminalProfile}
      terminalProfiles={terminal.profiles}
      configPath={configPath}
      isDismissDisabled={hasActiveModalDialog}
      onToggleTheme={toggleTheme}
      onToggleAutoSave={toggleAutoSave}
      onToggleGitAutoFetch={toggleGitAutoFetch}
      onChangeGitAutoFetchIntervalMs={setGitAutoFetchIntervalMs}
      onToggleAutoCheckUpdates={toggleAutoCheckUpdates}
      onChangeDefaultTerminalProfile={setDefaultTerminalProfile}
      onOpenConfigEditor={handleOpenConfigEditor}
      onClose={() => setIsSettingsOpen(false)}
    />
  ) : undefined

  const manualModalSlot = isManualOpen ? (
    <ManualModal
      content={manualMarkdown}
      theme={config.theme}
      isDismissDisabled={hasActiveModalDialog}
      onClose={() => setIsManualOpen(false)}
    />
  ) : undefined

  const appUpdate = useAppUpdate({
    wikiApi,
    onError: reportErrorBanner
  })

  const runMenuCommand = useCallback((command: AppMenuCommand): void => {
    if (!isEditorShortcutDisabledRef.current) {
      menuHandlersRef.current[command]()
    }
  }, [])

  const runMenuAction = useCallback(
    (action: MainMenuAction): void => {
      void wikiApi.menu.runAction?.(action)?.catch((error: unknown) => {
        reportErrorBanner(toErrorMessage(error, '메뉴 작업을 실행하지 못했습니다.'), error)
      })
    },
    [reportErrorBanner, wikiApi.menu]
  )

  const titleBarMenus = useMemo<TitleBarMenuGroup[]>(
    () => [
      {
        id: 'file',
        label: 'File',
        items: [
          {
            kind: 'item',
            id: 'open-folder',
            label: '폴더 열기...',
            shortcut: 'Ctrl+O',
            onSelect: () => runMenuCommand('open-folder')
          },
          { kind: 'separator', id: 'file-sep' },
          {
            kind: 'item',
            id: 'quit',
            label: 'Quit',
            onSelect: () => runMenuAction('quit')
          }
        ]
      },
      {
        id: 'settings',
        label: 'Settings',
        items: [
          {
            kind: 'item',
            id: 'toggle-settings',
            label: '설정 패널',
            onSelect: () => runMenuCommand('toggle-settings')
          },
          {
            kind: 'item',
            id: 'toggle-theme',
            label: '테마 전환',
            onSelect: () => runMenuCommand('toggle-theme')
          }
        ]
      },
      {
        id: 'terminal',
        label: 'Terminal',
        items: [
          {
            kind: 'item',
            id: 'toggle-terminal',
            label: '터미널 토글',
            shortcut: 'Ctrl+`',
            onSelect: () => runMenuCommand('toggle-terminal')
          },
          {
            kind: 'item',
            id: 'new-terminal',
            label: '새 터미널',
            shortcut: 'Ctrl+Shift+`',
            onSelect: () => runMenuCommand('new-terminal')
          }
        ]
      },
      {
        id: 'help',
        label: 'Help',
        items: [
          {
            kind: 'item',
            id: 'open-manual',
            label: '사용자 매뉴얼',
            onSelect: () => runMenuCommand('open-manual')
          },
          { kind: 'separator', id: 'help-sep' },
          {
            kind: 'item',
            id: 'check-for-updates',
            label: '업데이트 확인...',
            onSelect: appUpdate.checkForUpdates
          },
          {
            kind: 'item',
            id: 'copy-bug-report',
            label: 'Copy Bug Report',
            onSelect: () => runMenuAction('copy-bug-report')
          },
          {
            kind: 'item',
            id: 'open-log-folder',
            label: 'Open Log Folder',
            onSelect: () => runMenuAction('open-log-folder')
          },
          {
            kind: 'item',
            id: 'show-version',
            label: 'Version',
            onSelect: () => runMenuAction('show-version')
          }
        ]
      }
    ],
    [appUpdate.checkForUpdates, runMenuAction, runMenuCommand]
  )

  const terminalPanelSlot = (
    <TerminalPanel
      isOpen={terminal.isOpen}
      height={terminal.height}
      heightBounds={terminal.heightBounds}
      theme={config.theme}
      tabs={terminal.tabs}
      activeTabId={terminal.activeTabId}
      profiles={terminal.profiles}
      workspaceRootPath={activeWorkspaceRoot}
      errorMessage={terminal.errorMessage}
      onSelectTab={terminal.actions.selectTab}
      onCloseTab={terminal.actions.closeTab}
      onNewTerminal={(profileId) => void terminal.actions.createNewTerminal(profileId)}
      onCollapse={terminal.actions.collapsePanel}
      onResizeHeight={terminal.actions.resizePanel}
      onWriteSession={terminal.actions.writeSession}
      onResizeSession={terminal.actions.resizeSession}
      subscribeSessionData={terminal.actions.subscribeSessionData}
      onOpenExternalUrl={(url) => {
        void wikiApi.terminal?.openExternalUrl(url).catch(() => undefined)
      }}
      onOpenWorkspaceFile={(filePath, lineNumber, column) => {
        void editor.navigation.openFileAtLine(filePath, lineNumber, column)
      }}
    />
  )

  const handleBeforeOpenSchemaModal = useCallback((): void => {
    setIsSettingsOpen(false)
    setIsManualOpen(false)
  }, [])

  return (
    <VirtualTabRuntimeProvider value={virtualTabs}>
      <EditorWindowFrame
        titleBarSlot={
          <TitleBar
            title={windowTitle}
            menus={titleBarMenus}
            isMenuDisabled={isEditorShortcutDisabled}
          />
        }
        topBannerSlot={
          <UpdateBanner
            status={appUpdate.status}
            isDismissed={appUpdate.isDismissed}
            isInstalling={appUpdate.isInstalling}
            onInstall={appUpdate.installUpdate}
            onDismiss={appUpdate.dismissBanner}
            onRetry={appUpdate.checkForUpdates}
          />
        }
        closeGuard={closeGuard}
        showHeadingNumbers={config.showHeadingNumbers}
        onToggleHeadingNumbers={toggleShowHeadingNumbers}
        workspaceRootPath={workspace?.rootPath ?? null}
        activeDocumentKey={editor.activeBuffer?.key ?? null}
        getActiveDiffChangedFiles={(request) => {
          if (request.kind === 'branch-compare' && compare.state.summary) {
            return new Set(compare.state.summary.files.map((f) => f.path))
          }
          const commitDetail = git.panelState.graphState.commitDetail
          if (
            request.kind === 'commit' &&
            commitDetail.status === 'loaded' &&
            commitDetail.detail.hash === request.commitHash
          ) {
            return new Set(commitDetail.detail.files.map((f) => f.path))
          }
          const stashDetail = git.panelState.stashDetail
          if (
            request.kind === 'stash' &&
            stashDetail.status === 'loaded' &&
            stashDetail.detail.hash === request.stashHash
          ) {
            return new Set(stashDetail.detail.files.map((f) => f.path))
          }
          if (request.kind === 'unstaged' && git.panelState.status) {
            return new Set(git.panelState.status.unstaged.map((f) => f.path))
          }
          if (request.kind === 'staged' && git.panelState.status) {
            return new Set(git.panelState.status.staged.map((f) => f.path))
          }
          return undefined
        }}
        openWorkspaceFile={openWorkspaceFile}
        imageTransferContextValue={imageTransferContextValue}
        paneWorkspaceProps={{
          layout: editor.layout,
          buffers: editor.buffers,
          getDiffNavigation,
          theme: config.theme,
          autoSave: config.autoSave,
          workspaceMarkdownFiles: markdownFiles,
          dragState: editor.dragState,
          onSetSplitRatio: editor.setSplitRatio,
          onSplitWithTab: editor.splitWithTab,
          actions: editor.paneActions
        }}
        leftSidebarSlot={renderLeftSidebarSlot}
        terminalPanelSlot={terminalPanelSlot}
        settingsPanelSlot={settingsPanelSlot}
        manualModalSlot={manualModalSlot}
        isExternalModalOpen={hasExternalModalOpen}
        isSchemaModalDismissDisabled={git.panelState.stashDialogScope !== null}
        onBeforeOpenSchemaModal={handleBeforeOpenSchemaModal}
        navigation={editor.navigation}
      />
    </VirtualTabRuntimeProvider>
  )
}

interface MainLeftSidebarProps {
  workspaceRootPath: string | null
  sidebar: {
    activeView: LeftSidebarView
    isCollapsed: boolean
    width: number
    bounds: ReturnType<typeof computeDynamicBounds>
  }
  gitChangedCount: number
  gitBehindCount: number
  frontmatter: WindowFrameFrontmatterContext
  searchFocusRequest: SearchFocusRequest | null
  onSelectView: (view: LeftSidebarView) => void
  onResizeLeftSidebar: (nextWidth: number) => void
  onOpenSearchResultFile: (file: WorkspaceSearchFileResult) => void
  onOpenSearchLineMatch: (
    file: WorkspaceSearchFileResult,
    line: WorkspaceSearchLineMatch,
    query: string,
    resultOptions: ReturnType<typeof useWorkspaceSearch>['resultOptions']
  ) => void
  nonSearchViewSlot: React.ReactNode
}

function MainLeftSidebar({
  workspaceRootPath,
  sidebar,
  gitChangedCount,
  gitBehindCount,
  frontmatter,
  searchFocusRequest,
  onSelectView,
  onResizeLeftSidebar,
  onOpenSearchResultFile,
  onOpenSearchLineMatch,
  nonSearchViewSlot
}: MainLeftSidebarProps) {
  const workspaceSearch = useWorkspaceSearch({
    workspaceRootPath,
    schema: frontmatter.schemaResult?.schema ?? null
  })

  return (
    <>
      <ActivityBar
        activeView={sidebar.activeView}
        isCollapsed={sidebar.isCollapsed}
        gitChangedCount={gitChangedCount}
        gitBehindCount={gitBehindCount}
        onSelectView={onSelectView}
      />

      {!sidebar.isCollapsed && (
        <>
          <aside
            className="left-sidebar"
            aria-label="왼쪽 사이드바"
            style={{ width: `${sidebar.width}px` }}
          >
            {sidebar.activeView === 'search' ? (
              <SearchSidebarPanel
                workspaceRootPath={workspaceRootPath}
                query={workspaceSearch.query}
                options={workspaceSearch.options}
                hasFilterConditions={workspaceSearch.conditions.length > 0}
                schema={frontmatter.schemaResult?.schema ?? null}
                filterBarSlot={
                  <FrontmatterFilterBar
                    workspaceRootPath={workspaceRootPath}
                    schemaResult={frontmatter.schemaResult}
                    fieldValuesByKey={frontmatter.valuesByField}
                    conditions={workspaceSearch.conditions}
                    sort={workspaceSearch.sort}
                    onCreateDefaultSchema={frontmatter.createDefaultSchema}
                    onOpenSchemaModal={frontmatter.openSchemaModal}
                    onRequestFieldValues={frontmatter.refreshFieldValues}
                    onAddCondition={workspaceSearch.onAddCondition}
                    onUpdateCondition={workspaceSearch.onUpdateCondition}
                    onRemoveCondition={workspaceSearch.onRemoveCondition}
                    onClearConditions={workspaceSearch.onClearConditions}
                    onChangeSort={workspaceSearch.onChangeSort}
                  />
                }
                response={workspaceSearch.response}
                errorMessage={workspaceSearch.errorMessage}
                isSearching={workspaceSearch.isSearching}
                collapsedFileKeys={workspaceSearch.collapsedFileKeys}
                focusRequest={searchFocusRequest}
                onQueryChange={workspaceSearch.onQueryChange}
                onCompositionStart={workspaceSearch.onCompositionStart}
                onCompositionEnd={workspaceSearch.onCompositionEnd}
                onSubmitSearch={workspaceSearch.onSubmitSearch}
                onToggleOption={workspaceSearch.onToggleOption}
                onToggleFileCollapsed={workspaceSearch.onToggleFileCollapsed}
                onOpenFile={onOpenSearchResultFile}
                onOpenLineMatch={(file, line) =>
                  onOpenSearchLineMatch(
                    file,
                    line,
                    workspaceSearch.response?.query ?? workspaceSearch.query,
                    workspaceSearch.resultOptions
                  )
                }
                onClickSummaryBadge={workspaceSearch.onUpsertBadgeCondition}
              />
            ) : (
              nonSearchViewSlot
            )}
          </aside>
          <ResizableSeparator
            orientation="vertical"
            mode="pixel"
            direction={1}
            value={sidebar.width}
            bounds={sidebar.bounds}
            ariaLabel="왼쪽 사이드바 너비 조절"
            bodyClassName="is-resizing-sidebar"
            className="sidebar-resizer is-right"
            onChange={onResizeLeftSidebar}
          />
        </>
      )}
    </>
  )
}
