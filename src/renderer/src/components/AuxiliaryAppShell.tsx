import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { getWorkspaceDisplayName } from '@shared/workspace'
import { useConfigController } from '../hooks/useConfigController'
import { useEditorWorkspace } from '../hooks/useEditorWorkspace'
import { VirtualTabRuntimeProvider } from '../hooks/useVirtualTabRuntime'
import { useWikiApi } from '../hooks/useWikiApi'
import { useWindowTitle } from '../hooks/useWindowTitle'
import { AuxiliaryWindowSession } from '../stores/AuxiliaryWindowSession'
import { getPaneActiveTab } from '../stores/PaneTabStore'
import { resolveActiveTabContext } from '../stores/tabDescriptor'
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

  const sessionRef = useRef<AuxiliaryWindowSession | null>(null)
  if (!sessionRef.current) {
    sessionRef.current = new AuxiliaryWindowSession({
      wikiApi,
      confirm: {
        confirmAction: frame.requestConfirm,
        confirmCloseDirtyTab: frame.confirmCloseDirtyTab,
        isDialogOpen: () => frame.isDialogOpenRef.current
      },
      ui: {
        reportError: frame.reportErrorBanner
      }
    })
  }
  const session = sessionRef.current

  const sessionSnapshot = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
    session.getSnapshot
  )
  const virtualTabsSnapshot = useSyncExternalStore(
    session.virtualTabs.subscribe,
    session.virtualTabs.getSnapshot,
    session.virtualTabs.getSnapshot
  )

  useEffect(() => {
    session.setFrameDialogOpen(frame.isDialogOpen)
  }, [frame.isDialogOpen, session])

  useEffect(() => session.start(), [session])

  const editor = useEditorWorkspace({
    existingStores: session.editorStores,
    isAutoSavePaused: sessionSnapshot.isAutoSavePaused,
    isShortcutDisabled: frame.isFrameModalOpen,
    onError: frame.reportErrorBanner,
    onConfirmCloseDirtyTab: frame.confirmCloseDirtyTab
  })

  const virtualTabs = useMemo(
    () => ({
      diffTabsByKey: virtualTabsSnapshot.diffTabsByKey,
      snapshotsByKey: virtualTabsSnapshot.snapshotsByKey,
      openDiffTargetFile: session.virtualTabs.openDiffTargetFile,
      openSnapshotTargetFile: session.virtualTabs.openSnapshotTargetFile
    }),
    [
      session.virtualTabs,
      virtualTabsSnapshot.diffTabsByKey,
      virtualTabsSnapshot.snapshotsByKey
    ]
  )

  const activeTab = getPaneActiveTab(editor.layout.panes[editor.layout.activePaneId])
  const activeTitleName = resolveActiveTabContext(activeTab, {
    buffers: editor.buffers
  }).windowTitleContribution

  const workspaceName = sessionSnapshot.titleWorkspaceRootPath
    ? getWorkspaceDisplayName(sessionSnapshot.titleWorkspaceRootPath)
    : null
  const windowTitle = useWindowTitle(session.loadInitContext, activeTitleName, workspaceName)

  return (
    <VirtualTabRuntimeProvider value={virtualTabs}>
      <EditorWindowFrame
        initialRightSidebarCollapsed
        workspaceRootPath={sessionSnapshot.workspaceRootPath}
        activeDocumentKey={editor.activeBuffer?.key ?? null}
        titleBarSlot={<TitleBar title={windowTitle} />}
        closeGuard={session.closeGuard}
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
