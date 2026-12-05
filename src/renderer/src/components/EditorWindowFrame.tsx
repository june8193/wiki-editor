import {
  createContext,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore
} from 'react'
import { ListTree } from 'lucide-react'
import { toErrorMessage } from '@shared/errors'
import { FRONTMATTER_SCHEMA_FILE } from '@shared/frontmatter'
import type { GitDiffRequest } from '@shared/git'
import { useConfirmDialog, type ConfirmDialogState } from '../hooks/useConfirmDialog'
import {
  ImageTransferContext,
  type ImageTransferContextValue
} from '../hooks/useEditorImageTransfer'
import type { OpenedWorkspaceDocument } from '../hooks/useEditorWorkspace'
import { useErrorBanner } from '../hooks/useErrorBanner'
import { useFrontmatterFieldValues } from '../hooks/useFrontmatterFieldValues'
import { useFrontmatterSchema } from '../hooks/useFrontmatterSchema'
import { usePaneDocumentFind } from '../hooks/usePaneDocumentFind'
import { useVirtualTabRuntimeContext } from '../hooks/useVirtualTabRuntime'
import { useWikiApi } from '../hooks/useWikiApi'
import { useWindowCloseGuard } from '../hooks/useWindowCloseGuard'
import { clampToBounds, type RangeBounds } from '../hooks/useViewportBounds'
import type { PaneNavigationCoordinator } from '../stores/PaneNavigationCoordinator'
import { getPaneActiveTab, type PaneId } from '../stores/PaneTabStore'
import { resolveActiveTabContext } from '../stores/tabDescriptor'
import {
  createTwoSectionSplitState,
  toggleBottomSectionCollapsed,
  toggleTopSectionCollapsed,
  type TwoSectionSplitState,
  updateTopSectionRatio
} from '../utils/accordionSplit'
import { isEventOutsideShell, isSymbolSearchShortcut } from '../utils/workspaceSearch'
import { ConfirmDialog } from './ConfirmDialog'
import { FrontmatterSchemaModal } from './FrontmatterSchemaModal'
import type { PaneInteractionActions } from './PaneTabBar'
import { PaneWorkspace, type PaneWorkspaceProps } from './PaneWorkspace'
import { ResizableSeparator } from './ResizableSeparator'
import {
  RIGHT_SIDEBAR_DEFAULT_OUTLINE_RATIO,
  RightSidebarPanel
} from './RightSidebarPanel'
import { SymbolCandidatePopover } from './SymbolCandidatePopover'
import { SymbolContextMenu } from './SymbolContextMenu'
import { SymbolSearchPalette } from './SymbolSearchPalette'

const DEFAULT_IMAGE_TRANSFER_CONTEXT: ImageTransferContextValue = {}
const RIGHT_SIDEBAR_DEFAULT_WIDTH = 240
const RIGHT_SIDEBAR_WIDTH_BOUNDS: RangeBounds = {
  min: 180,
  max: 500,
  defaultValue: RIGHT_SIDEBAR_DEFAULT_WIDTH
}

interface RightSidebarState {
  isCollapsed: boolean
  width: number
}

export type WindowFramePaneWorkspaceProps = Omit<
  PaneWorkspaceProps,
  | 'jumpTargetByPane'
  | 'historyByPane'
  | 'onActiveHeadingChange'
  | 'getPaneFindControl'
  | 'isShortcutDisabled'
>

export type FrontmatterSchemaController = ReturnType<typeof useFrontmatterSchema>
export type FrontmatterFieldValuesController = ReturnType<typeof useFrontmatterFieldValues>

export interface WindowFrameFrontmatterContext {
  schemaResult: FrontmatterSchemaController['schemaResult']
  valuesByField: FrontmatterFieldValuesController['valuesByField']
  createDefaultSchema: FrontmatterSchemaController['createDefaultSchema']
  refreshFieldValues: FrontmatterFieldValuesController['refreshFieldValues']
  openSchemaModal: () => void
}

export interface WindowCloseGuardConfig {
  getDirtySummary: () => string | null
  saveDirtyBuffers: () => Promise<boolean>
  onBeforeShowDialog?: () => void
  onBeforeApproveClose?: () => Promise<void> | void
}

interface WindowFrameContextValue {
  shellRef: RefObject<HTMLDivElement | null>
  errorMessage: string | null
  reportErrorBanner: (message: string | null, error?: unknown) => void
  pendingDialog: ConfirmDialogState | null
  setPendingDialog: ReturnType<typeof useConfirmDialog>['setPendingDialog']
  dismissDialog: ReturnType<typeof useConfirmDialog>['dismissDialog']
  isDialogOpenRef: ReturnType<typeof useConfirmDialog>['isDialogOpenRef']
  confirmCloseDirtyTab: ReturnType<typeof useConfirmDialog>['confirmCloseDirtyTab']
  confirmUnsavedChanges: ReturnType<typeof useConfirmDialog>['confirmUnsavedChanges']
  requestUnsavedChanges: ReturnType<typeof useConfirmDialog>['requestUnsavedChanges']
  requestConfirm: ReturnType<typeof useConfirmDialog>['requestConfirm']
  isDialogOpen: boolean
  isSchemaModalOpen: boolean
  openSchemaModal: () => void
  closeSchemaModal: () => void
  isSymbolPaletteOpen: boolean
  setIsSymbolPaletteOpen: (open: boolean) => void
  isFrameModalOpen: boolean
}

const WindowFrameContext = createContext<WindowFrameContextValue | null>(null)

/**
 * Provides window-frame-level error banner, confirm dialog, schema modal,
 * symbol palette state, and shell ref to window shells and `EditorWindowFrame`.
 */
export function WindowFrameProvider({ children }: { children: ReactNode }) {
  const shellRef = useRef<HTMLDivElement | null>(null)
  const { errorMessage, reportErrorBanner } = useErrorBanner()
  const {
    pendingDialog,
    setPendingDialog,
    dismissDialog,
    isDialogOpenRef,
    confirmCloseDirtyTab,
    confirmUnsavedChanges,
    requestUnsavedChanges,
    requestConfirm
  } = useConfirmDialog()
  const [isSchemaModalOpen, setIsSchemaModalOpen] = useState(false)
  const [isSymbolPaletteOpen, setIsSymbolPaletteOpen] = useState(false)

  useEffect(() => {
    return () => {
      dismissDialog()
    }
  }, [dismissDialog])

  const openSchemaModal = useCallback((): void => {
    setIsSchemaModalOpen(true)
  }, [])

  const closeSchemaModal = useCallback((): void => {
    setIsSchemaModalOpen(false)
  }, [])

  const isDialogOpen = pendingDialog !== null
  const isFrameModalOpen = isDialogOpen || isSchemaModalOpen || isSymbolPaletteOpen

  const value = useMemo<WindowFrameContextValue>(
    () => ({
      shellRef,
      errorMessage,
      reportErrorBanner,
      pendingDialog,
      setPendingDialog,
      dismissDialog,
      isDialogOpenRef,
      confirmCloseDirtyTab,
      confirmUnsavedChanges,
      requestUnsavedChanges,
      requestConfirm,
      isDialogOpen,
      isSchemaModalOpen,
      openSchemaModal,
      closeSchemaModal,
      isSymbolPaletteOpen,
      setIsSymbolPaletteOpen,
      isFrameModalOpen
    }),
    [
      closeSchemaModal,
      confirmCloseDirtyTab,
      confirmUnsavedChanges,
      dismissDialog,
      errorMessage,
      isDialogOpen,
      isDialogOpenRef,
      isFrameModalOpen,
      isSchemaModalOpen,
      isSymbolPaletteOpen,
      openSchemaModal,
      pendingDialog,
      reportErrorBanner,
      requestConfirm,
      requestUnsavedChanges,
      setPendingDialog
    ]
  )

  return <WindowFrameContext.Provider value={value}>{children}</WindowFrameContext.Provider>
}

export function useWindowFrame(): WindowFrameContextValue {
  const context = useContext(WindowFrameContext)
  if (!context) {
    throw new Error('useWindowFrame must be used within WindowFrameProvider')
  }
  return context
}

export interface EditorWindowFrameProps {
  paneWorkspaceProps: WindowFramePaneWorkspaceProps
  navigation: PaneNavigationCoordinator
  openWorkspaceFile: (
    filePath: string,
    targetPaneId?: PaneId,
    explicitName?: string,
    isCancelled?: () => boolean
  ) => Promise<OpenedWorkspaceDocument | null>
  closeGuard: WindowCloseGuardConfig
  showHeadingNumbers: boolean
  onToggleHeadingNumbers: () => void
  workspaceRootPath?: string | null
  activeDocumentKey?: string | null
  getActiveDiffChangedFiles?: (request: GitDiffRequest) => ReadonlySet<string> | undefined
  imageTransferContextValue?: ImageTransferContextValue
  initialRightSidebarCollapsed?: boolean
  isExternalModalOpen?: boolean
  isSchemaModalDismissDisabled?: boolean
  onBeforeOpenSchemaModal?: () => void
  titleBarSlot?: ReactNode
  topBannerSlot?: ReactNode
  leftSidebarSlot?: ReactNode | ((frontmatter: WindowFrameFrontmatterContext) => ReactNode)
  terminalPanelSlot?: ReactNode
  settingsPanelSlot?: ReactNode
  manualModalSlot?: ReactNode
}

/**
 * Shared window frame owning the error banner, confirm dialog, window close guard,
 * frontmatter schema & field-values controllers, symbol search palette state,
 * modal shortcut suppression, pane workspace, and right sidebar.
 */
export function EditorWindowFrame({
  paneWorkspaceProps,
  navigation,
  openWorkspaceFile,
  closeGuard,
  showHeadingNumbers,
  onToggleHeadingNumbers,
  workspaceRootPath = null,
  activeDocumentKey = null,
  getActiveDiffChangedFiles,
  imageTransferContextValue,
  initialRightSidebarCollapsed = false,
  isExternalModalOpen = false,
  isSchemaModalDismissDisabled = false,
  onBeforeOpenSchemaModal,
  titleBarSlot,
  topBannerSlot,
  leftSidebarSlot,
  terminalPanelSlot,
  settingsPanelSlot,
  manualModalSlot
}: EditorWindowFrameProps) {
  const wikiApi = useWikiApi()
  const frame = useWindowFrame()
  const {
    shellRef,
    errorMessage,
    reportErrorBanner,
    pendingDialog,
    dismissDialog,
    confirmUnsavedChanges,
    isSchemaModalOpen,
    openSchemaModal: openFrameSchemaModal,
    closeSchemaModal,
    isSymbolPaletteOpen,
    setIsSymbolPaletteOpen,
    isFrameModalOpen
  } = frame

  const [rightSidebar, setRightSidebar] = useState<RightSidebarState>(() => ({
    isCollapsed: initialRightSidebarCollapsed,
    width: RIGHT_SIDEBAR_DEFAULT_WIDTH
  }))
  const [rightSidebarSplit, setRightSidebarSplit] = useState<TwoSectionSplitState>(() =>
    createTwoSectionSplitState(RIGHT_SIDEBAR_DEFAULT_OUTLINE_RATIO)
  )

  const handleCollapseRightSidebar = useCallback((): void => {
    setRightSidebar((prev) => (prev.isCollapsed ? prev : { ...prev, isCollapsed: true }))
  }, [])

  const handleExpandRightSidebar = useCallback((): void => {
    setRightSidebar((prev) => (prev.isCollapsed ? { ...prev, isCollapsed: false } : prev))
  }, [])

  const handleResizeRightSidebar = useCallback((nextWidth: number): void => {
    const clampedWidth = clampToBounds(nextWidth, RIGHT_SIDEBAR_WIDTH_BOUNDS)
    setRightSidebar((prev) =>
      prev.width === clampedWidth ? prev : { ...prev, width: clampedWidth }
    )
  }, [])

  const handleToggleOutlineCollapsed = useCallback((): void => {
    setRightSidebarSplit(toggleTopSectionCollapsed)
  }, [])

  const handleTogglePropertiesCollapsed = useCallback((): void => {
    setRightSidebarSplit(toggleBottomSectionCollapsed)
  }, [])

  const handleResizeOutlineRatio = useCallback((nextRatio: number): void => {
    setRightSidebarSplit((prev) =>
      updateTopSectionRatio(prev, nextRatio, RIGHT_SIDEBAR_DEFAULT_OUTLINE_RATIO)
    )
  }, [])

  const handleEnsureReferencesVisible = useCallback((): void => {
    setRightSidebar((prev) => (prev.isCollapsed ? { ...prev, isCollapsed: false } : prev))
    setRightSidebarSplit((prev) =>
      prev.isBottomCollapsed ? toggleBottomSectionCollapsed(prev) : prev
    )
  }, [])

  const frontmatterSchema = useFrontmatterSchema({
    workspaceRootPath,
    onError: reportErrorBanner
  })
  const frontmatterFieldValues = useFrontmatterFieldValues({
    workspaceRootPath,
    schema: frontmatterSchema.schemaResult?.schema ?? null,
    activeDocumentKey
  })

  const {
    schemaResult,
    isSchemaLoading,
    createDefaultSchema,
    saveSchema,
    ensureSchemaFilePath
  } = frontmatterSchema
  const { valuesByField, refreshFieldValues } = frontmatterFieldValues
  const canManageSchema = Boolean(workspaceRootPath || schemaResult !== null)

  const openSchemaModal = useCallback((): void => {
    onBeforeOpenSchemaModal?.()
    openFrameSchemaModal()
  }, [onBeforeOpenSchemaModal, openFrameSchemaModal])

  const workspaceRootRef = useRef(workspaceRootPath)
  workspaceRootRef.current = workspaceRootPath

  useEffect(() => {
    closeSchemaModal()
    setIsSymbolPaletteOpen(false)
  }, [closeSchemaModal, setIsSymbolPaletteOpen, workspaceRootPath])

  useWindowCloseGuard({
    wikiApi,
    getDirtySummary: closeGuard.getDirtySummary,
    saveDirtyBuffers: closeGuard.saveDirtyBuffers,
    confirmUnsavedChanges,
    onBeforeShowDialog: closeGuard.onBeforeShowDialog
      ? () => {
          closeGuard.onBeforeShowDialog?.()
          dismissDialog()
        }
      : undefined,
    onBeforeApproveClose: closeGuard.onBeforeApproveClose
  })

  const openSchemaRawJsonFile = useCallback(async (): Promise<boolean> => {
    const startedRoot = workspaceRootRef.current
    const targetPath = await ensureSchemaFilePath()
    if (startedRoot !== workspaceRootRef.current) return false
    if (!targetPath) {
      throw new Error('프론트매터 스키마 파일을 준비하지 못했습니다.')
    }
    const opened = await openWorkspaceFile(
      targetPath,
      undefined,
      FRONTMATTER_SCHEMA_FILE,
      () => startedRoot !== workspaceRootRef.current
    )
    if (startedRoot !== workspaceRootRef.current) return false
    return Boolean(opened)
  }, [ensureSchemaFilePath, openWorkspaceFile])

  const effectiveShortcutDisabled = isFrameModalOpen || isExternalModalOpen

  const paneFind = usePaneDocumentFind({
    layout: paneWorkspaceProps.layout,
    buffers: paneWorkspaceProps.buffers,
    workspaceRootPath,
    isShortcutDisabled: effectiveShortcutDisabled,
    shellRef
  })

  const navState = useSyncExternalStore(navigation.subscribe, navigation.getSnapshot)
  const virtualTabs = useVirtualTabRuntimeContext()

  useEffect(() => {
    navigation.setRuntimeContext({
      workspaceRootPath,
      diffsByKey: virtualTabs.diffsByKey,
      snapshotsByKey: virtualTabs.snapshotsByKey,
      openSnapshotTab: paneWorkspaceProps.actions.onOpenSnapshotTab,
      getActiveDiffChangedFiles,
      onRevealReferencesSection: handleEnsureReferencesVisible
    })
  }, [
    getActiveDiffChangedFiles,
    handleEnsureReferencesVisible,
    navigation,
    paneWorkspaceProps.actions.onOpenSnapshotTab,
    virtualTabs.diffsByKey,
    virtualTabs.snapshotsByKey,
    workspaceRootPath
  ])

  useEffect(() => {
    if (!navState.notFoundTooltip) return
    const timer = window.setTimeout(() => navigation.dismissTooltip(), 2500)
    const clear = (): void => navigation.dismissTooltip()
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        navigation.dismissTooltip()
      }
    }
    window.addEventListener('mousedown', clear)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('mousedown', clear)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [navState.notFoundTooltip, navigation])

  const paneActions = useMemo<PaneInteractionActions>(
    () => ({
      ...paneWorkspaceProps.actions,
      onNavigateLink: navigation.navigateMarkdownLink,
      onSymbolNavigate: navigation.handleSymbolNavigate,
      onSymbolContextMenu: navigation.handleSymbolContextMenu,
      onFindReferences: navigation.handleFindReferences,
      onGoBack: (paneId) => void navigation.goBack(paneId),
      onGoForward: (paneId) => void navigation.goForward(paneId)
    }),
    [navigation, paneWorkspaceProps.actions]
  )

  const activePaneId = paneWorkspaceProps.layout.activePaneId
  const isOtherModalOpen = effectiveShortcutDisabled && !isSymbolPaletteOpen
  const resolveActivePaletteScope = navigation.resolveActivePaletteScope
  useEffect(() => {
    const handleSymbolPaletteShortcut = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || !isSymbolSearchShortcut(event)) return
      if (isEventOutsideShell(event.target, shellRef.current)) return
      if (isSymbolPaletteOpen) {
        event.preventDefault()
        setIsSymbolPaletteOpen(false)
        return
      }
      if (isOtherModalOpen) return
      const scopeInfo = resolveActivePaletteScope()
      if (!scopeInfo.workspaceRootPath) return
      event.preventDefault()
      setIsSymbolPaletteOpen(true)
    }
    window.addEventListener('keydown', handleSymbolPaletteShortcut)
    return () => {
      window.removeEventListener('keydown', handleSymbolPaletteShortcut)
    }
  }, [
    isOtherModalOpen,
    isSymbolPaletteOpen,
    resolveActivePaletteScope,
    setIsSymbolPaletteOpen,
    shellRef
  ])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || effectiveShortcutDisabled) return
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        void navigation.goBack(activePaneId)
      } else if (event.key === 'ArrowRight') {
        event.preventDefault()
        void navigation.goForward(activePaneId)
      }
    }
    const handleMouseUp = (event: MouseEvent): void => {
      if (effectiveShortcutDisabled) return
      if (event.button === 3) {
        event.preventDefault()
        void navigation.goBack(activePaneId)
      } else if (event.button === 4) {
        event.preventDefault()
        void navigation.goForward(activePaneId)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('mouseup', handleMouseUp)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('mouseup', handleMouseUp)
    }
  }, [activePaneId, effectiveShortcutDisabled, navigation])

  const activePane = paneWorkspaceProps.layout.panes[paneWorkspaceProps.layout.activePaneId]
  const activeTab = getPaneActiveTab(activePane)
  const activeTabContext = resolveActiveTabContext(activeTab, {
    buffers: paneWorkspaceProps.buffers,
    diffsByKey: virtualTabs.diffsByKey,
    snapshotsByKey: virtualTabs.snapshotsByKey
  })
  const activeBufferKey = activeTabContext.descriptor?.documentBufferKey ?? null
  const rightSidebarDocument = activeTabContext.rightSidebar.document
  const onPaneChangeContent = paneWorkspaceProps.actions.onChangeContent

  const handlePropertiesChangeContent = useCallback(
    (nextContent: string): void => {
      if (!activeBufferKey) return
      onPaneChangeContent(activeBufferKey, nextContent)
    },
    [activeBufferKey, onPaneChangeContent]
  )

  const frontmatterContext = useMemo<WindowFrameFrontmatterContext>(
    () => ({
      schemaResult,
      valuesByField,
      createDefaultSchema,
      refreshFieldValues,
      openSchemaModal
    }),
    [createDefaultSchema, openSchemaModal, refreshFieldValues, schemaResult, valuesByField]
  )

  const resolvedLeftSidebarSlot =
    typeof leftSidebarSlot === 'function' ? leftSidebarSlot(frontmatterContext) : leftSidebarSlot

  return (
    <div ref={shellRef} className="app-shell" data-theme={paneWorkspaceProps.theme}>
      {titleBarSlot}
      {topBannerSlot}
      {errorMessage && (
        <div className="error-banner" role="alert">
          {errorMessage}
        </div>
      )}

      <main className="app-main">
        {resolvedLeftSidebarSlot}

        <div className="center-workspace-column">
          <ImageTransferContext.Provider
            value={imageTransferContextValue ?? DEFAULT_IMAGE_TRANSFER_CONTEXT}
          >
            <PaneWorkspace
              {...paneWorkspaceProps}
              isShortcutDisabled={effectiveShortcutDisabled}
              jumpTargetByPane={navState.jumpTargetByPane}
              historyByPane={navState.historyByPane}
              getPaneFindControl={paneFind.getPaneFindControl}
              onActiveHeadingChange={navigation.reportActiveHeading}
              actions={paneActions}
            />
          </ImageTransferContext.Provider>
          {terminalPanelSlot}
        </div>

        {!rightSidebar.isCollapsed ? (
          <>
            <ResizableSeparator
              orientation="vertical"
              mode="pixel"
              direction={-1}
              value={rightSidebar.width}
              bounds={RIGHT_SIDEBAR_WIDTH_BOUNDS}
              ariaLabel="우측 사이드바 너비 조절"
              bodyClassName="is-resizing-sidebar"
              className="sidebar-resizer is-left"
              onChange={handleResizeRightSidebar}
            />
            <aside
              className="right-sidebar"
              aria-label="우측 사이드바"
              style={{ width: `${rightSidebar.width}px` }}
            >
              <RightSidebarPanel
                document={rightSidebarDocument}
                splitState={rightSidebarSplit}
                onToggleOutlineCollapsed={handleToggleOutlineCollapsed}
                onTogglePropertiesCollapsed={handleTogglePropertiesCollapsed}
                onResizeOutlineRatio={handleResizeOutlineRatio}
                outlineProps={{
                  activeHeadingIndex: navState.activeHeadingIndex,
                  onSelectHeading: navigation.selectOutlineHeading,
                  onSelectSymbol: navigation.selectOutlineSymbol,
                  showHeadingNumbers,
                  onToggleHeadingNumbers,
                  onCollapse: handleCollapseRightSidebar
                }}
                propertiesProps={{
                  schemaResult,
                  fieldValuesByKey: valuesByField,
                  isSchemaLoading,
                  canManageSchema,
                  onChangeContent: handlePropertiesChangeContent,
                  onCreateDefaultSchema: createDefaultSchema,
                  onRequestFieldValues: refreshFieldValues,
                  onOpenSchemaModal: openSchemaModal,
                  onOpenSchemaRawJson: () => {
                    const startedRoot = workspaceRootRef.current
                    reportErrorBanner(null)
                    void openSchemaRawJsonFile().catch((error: unknown) => {
                      if (startedRoot === workspaceRootRef.current) {
                        reportErrorBanner(
                          toErrorMessage(error, '프론트매터 스키마 파일을 준비하지 못했습니다.'),
                          error
                        )
                      }
                    })
                  }
                }}
                referencesProps={{
                  state: navState.referencesState
                }}
              />
            </aside>
          </>
        ) : (
          <button
            type="button"
            className="right-sidebar-expand-tab"
            aria-label="문서 목차 펼치기"
            title="문서 목차 펼치기"
            onClick={handleExpandRightSidebar}
          >
            <ListTree size={18} strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}
      </main>

      {isSchemaModalOpen && canManageSchema && (
        <FrontmatterSchemaModal
          schemaResult={schemaResult}
          isDismissDisabled={pendingDialog !== null || isSchemaModalDismissDisabled}
          shellRef={shellRef}
          onSaveSchema={saveSchema}
          onOpenRawJson={async () => {
            const startedRoot = workspaceRootRef.current
            const opened = await openSchemaRawJsonFile()
            if (startedRoot !== workspaceRootRef.current) return
            if (!opened) {
              reportErrorBanner(null)
              throw new Error('스키마 JSON 파일을 열지 못했습니다.')
            }
            closeSchemaModal()
          }}
          onClose={closeSchemaModal}
        />
      )}

      {settingsPanelSlot}

      {manualModalSlot}

      <SymbolCandidatePopover
        popover={navState.candidatePopover}
        notFoundNotice={navState.notFoundTooltip}
        onSelectCandidate={navigation.selectCandidate}
        onDismiss={navigation.dismissPopover}
      />

      <SymbolContextMenu
        menu={navState.contextMenu}
        onGoToDefinition={navigation.runContextMenuGoToDefinition}
        onFindReferences={navigation.runContextMenuFindReferences}
        onDismiss={navigation.dismissContextMenu}
        onClampPosition={navigation.clampContextMenuPosition}
      />

      {isSymbolPaletteOpen && (
        <SymbolSearchPalette
          isOpen={isSymbolPaletteOpen}
          scopeInfo={navigation.resolveActivePaletteScope()}
          searchSymbols={(request) =>
            wikiApi.workspace.searchSymbols?.(request) ?? Promise.resolve([])
          }
          onSelectMatch={(match, pinned) => {
            navigation.jumpToPaletteMatch(match, navigation.resolveActivePaletteScope(), pinned)
          }}
          onClose={() => setIsSymbolPaletteOpen(false)}
        />
      )}

      {pendingDialog && (
        <ConfirmDialog
          title={pendingDialog.title}
          message={pendingDialog.message}
          confirmLabel={pendingDialog.confirmLabel}
          confirmTone={pendingDialog.confirmTone}
          secondaryLabel={pendingDialog.secondaryLabel}
          onConfirm={() => void pendingDialog.onConfirm()}
          onSecondary={
            pendingDialog.onSecondary ? () => void pendingDialog.onSecondary!() : undefined
          }
          onCancel={() => {
            pendingDialog.onCancel?.()
            dismissDialog()
          }}
        />
      )}
    </div>
  )
}
