import { useEffect, useMemo, useState } from 'react'
import { createWindowInitContextLoader } from '@shared/window'
import { getWorkspaceDisplayName } from '@shared/workspace'
import { useConfigController } from '../hooks/useConfigController'
import { useEditorWorkspace } from '../hooks/useEditorWorkspace'
import { useVirtualTabRuntime, VirtualTabRuntimeProvider } from '../hooks/useVirtualTabRuntime'
import { useWikiApi } from '../hooks/useWikiApi'
import { useWindowTitle } from '../hooks/useWindowTitle'
import { getPaneActiveTab } from '../stores/PaneTabStore'
import { describeTab, resolveActiveTabContext } from '../stores/tabDescriptor'
import { EditorWindowFrame, useWindowFrame, WindowFrameProvider } from './EditorWindowFrame'
import { TitleBar } from './TitleBar'

/**
 * Auxiliary window shell dedicated to detached document tabs: omits application menu bar,
 * activity bar, left sidebar, and settings panel; starts with the right sidebar collapsed;
 * tracks the active document title; and closes when open tabs drop to zero.
 */
export function AuxiliaryAppShell() {
  return (
    <WindowFrameProvider>
      <AuxiliaryAppShellContent />
    </WindowFrameProvider>
  )
}

function AuxiliaryAppShellContent() {
  const wikiApi = useWikiApi()
  const frame = useWindowFrame()
  const { store: configStore, snapshot: configSnapshot } = useConfigController({
    onError: frame.reportErrorBanner
  })
  const { config } = configSnapshot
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

  const editor = useEditorWorkspace({
    isAutoSavePaused: frame.isDialogOpen,
    isShortcutDisabled: frame.isFrameModalOpen,
    loadInitContext,
    onError: frame.reportErrorBanner,
    onConfirmCloseDirtyTab: frame.confirmCloseDirtyTab,
    onConfirmAction: frame.requestConfirm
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
        activeDocumentKey={editor.activeBuffer?.key ?? null}
        titleBarSlot={<TitleBar title={windowTitle} />}
        closeGuard={{
          getDirtySummary: editor.getDirtyCloseSummary,
          saveDirtyBuffers: editor.ensureCloseBuffersSaved
        }}
        showHeadingNumbers={config.showHeadingNumbers}
        onToggleHeadingNumbers={() => {
          const current = configStore.getSnapshot().config.showHeadingNumbers
          void configStore.update({ showHeadingNumbers: !current })
        }}
        openWorkspaceFile={editor.openWorkspaceFile}
        navigation={editor.navigation}
        paneWorkspaceProps={{
          layout: editor.layout,
          buffers: editor.buffers,
          theme: config.theme,
          autoSave: config.autoSave,
          dragState: editor.dragState,
          onSetSplitRatio: editor.setSplitRatio,
          onSplitWithTab: editor.splitWithTab,
          actions: editor.paneActions
        }}
      />
    </VirtualTabRuntimeProvider>
  )
}
