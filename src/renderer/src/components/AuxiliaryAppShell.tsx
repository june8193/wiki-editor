import { useEffect, useMemo, useState } from 'react'
import { createWindowInitContextLoader } from '@shared/window'
import { getWorkspaceDisplayName } from '@shared/workspace'
import { useVirtualTabRuntime, VirtualTabRuntimeProvider } from '../hooks/useVirtualTabRuntime'
import { useConfigController } from '../hooks/useConfigController'
import { useConfirmDialog } from '../hooks/useConfirmDialog'
import { useEditorWorkspace } from '../hooks/useEditorWorkspace'
import { useErrorBanner } from '../hooks/useErrorBanner'
import { useFrontmatterFieldValues } from '../hooks/useFrontmatterFieldValues'
import { useFrontmatterSchema } from '../hooks/useFrontmatterSchema'
import { useWikiApi } from '../hooks/useWikiApi'
import { useWindowCloseGuard } from '../hooks/useWindowCloseGuard'
import { useWindowTitle } from '../hooks/useWindowTitle'
import { getPaneActiveTab } from '../stores/PaneTabStore'
import { describeTab, resolveActiveTabContext } from '../stores/tabDescriptor'
import { EditorWindowFrame } from './EditorWindowFrame'
import { TitleBar } from './TitleBar'

/**
 * Auxiliary window shell dedicated to detached document tabs: omits application menu bar,
 * activity bar, left sidebar, and settings panel; starts with the right sidebar collapsed;
 * tracks the active document title; and closes when open tabs drop to zero.
 */
export function AuxiliaryAppShell() {
  const wikiApi = useWikiApi()
  const { errorMessage, reportErrorBanner } = useErrorBanner()
  const { pendingDialog, dismissDialog, confirmCloseDirtyTab, confirmUnsavedChanges, requestConfirm } =
    useConfirmDialog()
  const { config, toggleShowHeadingNumbers } = useConfigController({
    onError: reportErrorBanner
  })
  const [isSchemaModalOpen, setIsSchemaModalOpen] = useState(false)
  const [isSymbolPaletteOpen, setIsSymbolPaletteOpen] = useState(false)
  const loadInitContext = useMemo(
    () => createWindowInitContextLoader(wikiApi.window),
    [wikiApi.window]
  )
  const [initWorkspaceRootPath, setInitWorkspaceRootPath] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    void loadInitContext().then((context) => {
      if (!cancelled && context?.initialWorkspacePath) {
        setInitWorkspaceRootPath(context.initialWorkspacePath)
      }
    })
    return () => {
      cancelled = true
    }
  }, [loadInitContext])
  const isDialogOpen = pendingDialog !== null
  const isShortcutDisabled = isDialogOpen || isSchemaModalOpen || isSymbolPaletteOpen
  const editor = useEditorWorkspace({
    isAutoSavePaused: isDialogOpen,
    isShortcutDisabled,
    loadInitContext,
    onError: reportErrorBanner,
    onConfirmCloseDirtyTab: confirmCloseDirtyTab,
    onConfirmAction: requestConfirm
  })
  const frontmatterSchema = useFrontmatterSchema({
    workspaceRootPath: null,
    onError: reportErrorBanner
  })
  const frontmatterFieldValues = useFrontmatterFieldValues({
    workspaceRootPath: null,
    schema: frontmatterSchema.schemaResult?.schema ?? null,
    activeDocumentKey: editor.activeBuffer?.key ?? null
  })

  const activeTab = getPaneActiveTab(editor.layout.panes[editor.layout.activePaneId])
  const auxiliaryWorkspaceRootPath = useMemo(() => {
    if (activeTab) {
      const activeRoot = describeTab(activeTab).workspaceRootPath
      if (activeRoot) return activeRoot
    }
    for (const pane of [editor.layout.panes.primary, editor.layout.panes.secondary]) {
      for (const tab of pane.tabs) {
        const root = describeTab(tab).workspaceRootPath
        if (root) return root
      }
    }
    return null
  }, [activeTab, editor.layout.panes.primary, editor.layout.panes.secondary])

  const virtualTabs = useVirtualTabRuntime({
    gitApi: wikiApi.git,
    openWorkspaceFile: editor.openWorkspaceFile,
    getLayout: () => editor.getLayoutSnapshot().layout,
    subscribeLayout: editor.subscribeLayout
  })

  useWindowCloseGuard({
    wikiApi,
    getDirtySummary: editor.getDirtyCloseSummary,
    saveDirtyBuffers: editor.ensureCloseBuffersSaved,
    confirmUnsavedChanges
  })

  const activeTitleName = resolveActiveTabContext(activeTab, {
    buffers: editor.buffers
  }).windowTitleContribution

  const titleWorkspaceRootPath = initWorkspaceRootPath ?? auxiliaryWorkspaceRootPath
  const workspaceName = titleWorkspaceRootPath
    ? getWorkspaceDisplayName(titleWorkspaceRootPath)
    : null
  const windowTitle = useWindowTitle(loadInitContext, activeTitleName, workspaceName)

  return (
    <VirtualTabRuntimeProvider value={virtualTabs}>
      <EditorWindowFrame
        initialRightSidebarCollapsed
        workspaceRootPath={auxiliaryWorkspaceRootPath}
        titleBarSlot={<TitleBar title={windowTitle} />}
        errorMessage={errorMessage}
        pendingDialog={pendingDialog}
        onDismissDialog={dismissDialog}
        isSchemaModalOpen={isSchemaModalOpen}
        onOpenSchemaModal={() => setIsSchemaModalOpen(true)}
        onCloseSchemaModal={() => setIsSchemaModalOpen(false)}
        onSymbolPaletteOpenChange={setIsSymbolPaletteOpen}
        showHeadingNumbers={config.showHeadingNumbers}
        onToggleHeadingNumbers={toggleShowHeadingNumbers}
        frontmatterSchema={frontmatterSchema}
        frontmatterFieldValues={frontmatterFieldValues}
        openWorkspaceFile={editor.openWorkspaceFile}
        reportErrorBanner={reportErrorBanner}
        navigation={editor.navigation}
        paneWorkspaceProps={{
          layout: editor.layout,
          buffers: editor.buffers,
          theme: config.theme,
          autoSave: config.autoSave,
          isShortcutDisabled,
          dragState: editor.dragState,
          onSetSplitRatio: editor.setSplitRatio,
          onSplitWithTab: editor.splitWithTab,
          actions: editor.paneActions
        }}
      />
    </VirtualTabRuntimeProvider>
  )
}
