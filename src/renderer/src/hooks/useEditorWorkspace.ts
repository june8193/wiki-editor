import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { TEXT_ENCODING_LABELS, type TextEncoding } from '@shared/encoding'
import { toErrorMessage } from '@shared/errors'
import { canDetachTabFromWindow, type WindowInitContext } from '@shared/window'
import type { ConfirmActionDialogRequest } from '../utils/confirmPrompts'
import type { PaneInteractionActions } from '../components/PaneTabBar'
import {
  isImageDocument,
  resolveEditorShortcut,
  resolveEffectiveEditorMode
} from '../editor/editorModes'
import {
  createEditorWorkspaceStores,
  type EditorWorkspaceStores
} from '../stores/EditorWorkspaceStores'
import {
  countLayoutTabs,
  extractLayoutBufferKeys,
  getPaneActiveTab
} from '../stores/PaneTabStore'
import {
  type DirtyTabClosePrompt,
  type OpenedWorkspaceDocument
} from '../stores/RendererBufferSyncClient'
import {
  type RestoreWorkspaceLayoutOptions,
  restoreWorkspacePaneLayout,
  type WorkspaceLayoutSnapshot
} from '../stores/workspaceLayoutPersistence'
import { useWikiApi } from './useWikiApi'

export type { OpenedWorkspaceDocument }

export type DirtyTabCloseRequest = DirtyTabClosePrompt

interface UseEditorWorkspaceOptions {
  existingStores?: EditorWorkspaceStores
  isAutoSavePaused: boolean
  isShortcutDisabled?: boolean
  loadInitContext?: () => Promise<WindowInitContext | null>
  onWorkspaceSaved?: () => void
  onError: (message: string | null, error?: unknown) => void
  onConfirmCloseDirtyTab: (request: DirtyTabCloseRequest) => void
  onConfirmAction?: (request: ConfirmActionDialogRequest) => Promise<boolean>
}

/**
 * Provides React-bound workspace buffer and 2-pane tab actions backed by the shared buffer hub.
 */
export function useEditorWorkspace({
  existingStores,
  isAutoSavePaused,
  isShortcutDisabled = isAutoSavePaused,
  loadInitContext,
  onWorkspaceSaved,
  onError,
  onConfirmCloseDirtyTab,
  onConfirmAction
}: UseEditorWorkspaceOptions) {
  const wikiApi = useWikiApi()
  const ownsLifecycle = !existingStores
  const isShortcutDisabledRef = useRef<boolean>(isShortcutDisabled)
  const callbacksRef = useRef({
    onWorkspaceSaved,
    onError,
    onConfirmCloseDirtyTab,
    onConfirmAction
  })

  isShortcutDisabledRef.current = isShortcutDisabled
  callbacksRef.current = {
    onWorkspaceSaved,
    onError,
    onConfirmCloseDirtyTab,
    onConfirmAction
  }

  const storesRef = useRef<EditorWorkspaceStores | null>(existingStores ?? null)
  if (!storesRef.current) {
    storesRef.current = createEditorWorkspaceStores({
      wikiApi,
      loadInitContext,
      onWorkspaceSaved: () => callbacksRef.current.onWorkspaceSaved?.(),
      onError: (message, error) => callbacksRef.current.onError(message, error),
      onConfirmCloseDirtyTab: (request) => callbacksRef.current.onConfirmCloseDirtyTab(request),
      onConfirmAction: (request) =>
        callbacksRef.current.onConfirmAction?.(request) ?? Promise.resolve(false)
    })
  }
  const { bufferStore, tabStore, syncClient, tabDragController, navigation } = storesRef.current

  const buffers = useSyncExternalStore(bufferStore.subscribe, bufferStore.getSnapshot)
  const layout = useSyncExternalStore(tabStore.subscribe, tabStore.getSnapshot)
  const layoutSnapshot = useMemo<WorkspaceLayoutSnapshot>(
    () => ({ layout, buffers }),
    [buffers, layout]
  )
  const dragState = useSyncExternalStore(
    tabDragController.subscribe,
    tabDragController.getSnapshot
  )
  const activeTab = getPaneActiveTab(layout.panes[layout.activePaneId])
  const activeBuffer =
    activeTab?.kind === 'document' ? buffers[activeTab.bufferKey] : undefined
  const activeFilePath = activeBuffer?.kind === 'workspace' ? activeBuffer.path : null
  const totalTabCount = countLayoutTabs(layout)
  const canDetachToNewWindow = canDetachTabFromWindow(wikiApi.window?.role, totalTabCount)

  const paneActions = useMemo<PaneInteractionActions>(
    () => ({
      onFocusPane: tabStore.focusPane,
      onActivateTab: tabStore.activateTab,
      onCloseTab: syncClient.requestCloseTab,
      onCloseOtherTabs: syncClient.requestCloseOtherTabs,
      onCloseAllTabs: syncClient.requestCloseAllTabs,
      onMoveTab: tabStore.moveTab,
      onDuplicateTab: tabStore.duplicateTabToOtherPane,
      ...(canDetachToNewWindow
        ? {
            onDetachTabToNewWindow: (paneId, tabId) =>
              void syncClient.detachTabToNewWindow(paneId, tabId)
          }
        : {}),
      onStartTabDrag: tabDragController.startDrag,
      onDropExternalTab: (target, dragSessionId) =>
        void tabDragController.acceptExternalDrop(target, dragSessionId),
      onDropTabInWindow: tabDragController.completeInWindowDrop,
      onCancelTabDrag: tabDragController.cancelDrag,
      onEndTabDrag: (screenPoint) => void tabDragController.endDrag(screenPoint),
      onChangeContent: syncClient.updateBufferContent,
      onSaveBuffer: syncClient.saveBufferByKey,
      onChangeEncoding: (bufferKey: string, nextEncoding: TextEncoding) => {
        callbacksRef.current.onError(null)
        void syncClient.setEncoding(bufferKey, nextEncoding).catch((error: unknown) => {
          callbacksRef.current.onError(
            toErrorMessage(error, '인코딩 변경에 실패했습니다.'),
            error
          )
        })
      },
      onReopenWithEncoding: (bufferKey: string, targetEncoding: TextEncoding) => {
        void (async () => {
          const buffer = bufferStore.getBuffer(bufferKey)
          if (!buffer) return
          if (buffer.isDirty && callbacksRef.current.onConfirmAction) {
            const label = TEXT_ENCODING_LABELS[targetEncoding]
            const confirmed = await callbacksRef.current.onConfirmAction({
              title: '인코딩으로 다시 열기',
              message: `"${buffer.name}"에 저장하지 않은 변경 사항이 있습니다. ${label} 인코딩으로 다시 열면 변경 사항이 사라집니다. 계속할까요?`,
              confirmLabel: '다시 열기',
              confirmTone: 'danger'
            })
            if (!confirmed) return
          }
          callbacksRef.current.onError(null)
          await syncClient.reopenWithEncoding(bufferKey, targetEncoding)
        })().catch((error: unknown) => {
          callbacksRef.current.onError(
            toErrorMessage(error, '인코딩으로 다시 열기에 실패했습니다.'),
            error
          )
        })
      },
      onUpdateTabViewState: tabStore.updateTabViewState,
      onChangeDiffViewMode: tabStore.updateDiffTabViewMode,
      onPinTab: tabStore.pinTab,
      onOpenSnapshotTab: tabStore.openSnapshotTab,
      onUpdateSnapshotScrollTop: tabStore.updateSnapshotTabScrollTop
    }),
    [bufferStore, canDetachToNewWindow, syncClient, tabDragController, tabStore]
  )

  useEffect(() => {
    if (!ownsLifecycle) return
    const stopSync = syncClient.start()
    const stopDrag = tabDragController.start()
    return () => {
      navigation.dispose()
      stopDrag()
      stopSync()
    }
  }, [navigation, ownsLifecycle, syncClient, tabDragController])

  useEffect(() => {
    if (!ownsLifecycle) return
    void wikiApi.buffer.setAutoSavePaused(isAutoSavePaused).catch(() => undefined)
  }, [isAutoSavePaused, ownsLifecycle, wikiApi])

  useEffect(() => {
    const bufferKeys = extractLayoutBufferKeys(layout)
    const nonBufferTabCount = Math.max(0, countLayoutTabs(layout) - bufferKeys.length)
    syncClient.syncWindowTabs(bufferKeys, nonBufferTabCount)
  }, [layout, syncClient])

  // Global fallback Ctrl+S and mode-switch shortcut handler when focus is outside a specific pane editor
  useEffect(() => {
    const handleGlobalKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || isShortcutDisabledRef.current) return
      const activeTab = tabStore.getActiveTab()
      if (!activeTab || activeTab.kind !== 'document') return
      const activeBuffer = bufferStore.getBuffer(activeTab.bufferKey)
      const isImage = isImageDocument(activeBuffer)
      const { allowRichModes, effectiveMode } = resolveEffectiveEditorMode(
        activeBuffer,
        activeTab.mode
      )

      const shortcut = resolveEditorShortcut(event, effectiveMode, allowRichModes, isImage)
      if (!shortcut) return

      event.preventDefault()
      if (shortcut.type === 'save') {
        syncClient.saveActivePaneDocument()
      } else if (shortcut.type === 'mode' && shortcut.mode !== activeTab.mode) {
        tabStore.updateTabViewState(tabStore.getSnapshot().activePaneId, activeTab.id, {
          mode: shortcut.mode
        })
      }
    }
    window.addEventListener('keydown', handleGlobalKeyDown)
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown)
    }
  }, [bufferStore, syncClient, tabStore])

  return {
    buffers,
    layout,
    activeBuffer,
    activeFilePath,
    dragState,
    paneActions,
    navigation,
    openWorkspaceFile: syncClient.openWorkspaceFile,
    openConfigDocument: syncClient.openConfigDocument,
    refreshCleanConfig: syncClient.refreshCleanConfig,
    openCreatedFile: syncClient.openCreatedFile,
    ensureAllWorkspaceBuffersSaved: syncClient.ensureAllWorkspaceBuffersSaved,
    getDirtyWorkspaceSummary: syncClient.getDirtyWorkspaceSummary,
    getDirtyCloseSummary: syncClient.getDirtyCloseSummary,
    ensureCloseBuffersSaved: syncClient.ensureCloseBuffersSaved,
    setSplitRatio: tabStore.setSplitRatio,
    splitWithTab: tabStore.splitWithTab,
    openDiffTab: tabStore.openDiffTab,
    openSnapshotTab: tabStore.openSnapshotTab,
    listOpenDiffRequests: tabStore.listOpenDiffRequests,
    subscribeLayout: tabStore.subscribe,
    closeUnstagedDiffTabsForPaths: tabStore.closeUnstagedDiffTabsForPaths,
    closeUnstagedDiffTabsExcept: tabStore.closeUnstagedDiffTabsExcept,
    closeStagedDiffTabsExcept: tabStore.closeStagedDiffTabsExcept,
    closeAllUnstagedDiffTabs: tabStore.closeAllUnstagedDiffTabs,
    reconcileStashDiffTabs: tabStore.reconcileStashDiffTabs,
    reconcileBranchCompareDiffTabs: tabStore.reconcileBranchCompareDiffTabs,
    prepareWorkspacePathsForDiscard: syncClient.prepareWorkspacePathsForDiscard,
    finishWorkspacePathsDiscard: syncClient.finishWorkspacePathsDiscard,
    clearWorkspaceBuffers: syncClient.clearWorkspaceBuffers,
    restoreWorkspaceLayout: (options: RestoreWorkspaceLayoutOptions) =>
      restoreWorkspacePaneLayout(syncClient, options),
    layoutSnapshot,
    getLayoutSnapshot: (): WorkspaceLayoutSnapshot => ({
      layout: tabStore.getSnapshot(),
      buffers: bufferStore.getSnapshot()
    }),
    syncRenamedPath: syncClient.syncRenamedPath,
    syncDeletedPath: syncClient.syncDeletedPath,
    reconcileWorkspaceBuffersWithDisk: syncClient.reconcileWorkspaceBuffersWithDisk
  }
}
