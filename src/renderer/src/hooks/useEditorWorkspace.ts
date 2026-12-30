import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { type TextEncoding } from '@shared/encoding'
import { toErrorMessage } from '@shared/errors'
import { canDetachTabFromWindow } from '@shared/window'
import type { PaneInteractionActions } from '../components/PaneTabBar'
import {
  isImageDocument,
  resolveEditorShortcut,
  resolveEffectiveEditorMode
} from '../editor/editorModes'
import type { EditorWorkspaceStores } from '../stores/EditorWorkspaceStores'
import {
  countLayoutTabs,
  extractLayoutBufferKeys,
  getPaneActiveTab
} from '../stores/PaneTabStore'
import { useWikiApi } from './useWikiApi'

interface UseEditorWorkspaceOptions {
  stores: EditorWorkspaceStores
  isShortcutDisabled: boolean
  onError: (message: string | null, error?: unknown) => void
}

/**
 * Thin React binding hook subscribing to session-owned `EditorWorkspaceStores`,
 * memoizing pane interaction handlers, syncing window tab presence, and handling
 * fallback editor shortcuts outside focused editors.
 */
export function useEditorWorkspace({
  stores,
  isShortcutDisabled,
  onError
}: UseEditorWorkspaceOptions) {
  const wikiApi = useWikiApi()
  const isShortcutDisabledRef = useRef<boolean>(isShortcutDisabled)
  const onErrorRef = useRef(onError)

  isShortcutDisabledRef.current = isShortcutDisabled
  onErrorRef.current = onError

  const {
    bufferStore,
    tabStore,
    syncClient,
    tabDragController,
    reopenBufferWithEncoding
  } = stores

  const buffers = useSyncExternalStore(bufferStore.subscribe, bufferStore.getSnapshot)
  const layout = useSyncExternalStore(tabStore.subscribe, tabStore.getSnapshot)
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
        onErrorRef.current(null)
        void syncClient.setEncoding(bufferKey, nextEncoding).catch((error: unknown) => {
          onErrorRef.current(
            toErrorMessage(error, '인코딩 변경에 실패했습니다.'),
            error
          )
        })
      },
      onReopenWithEncoding: (bufferKey: string, targetEncoding: TextEncoding) => {
        void reopenBufferWithEncoding(bufferKey, targetEncoding)
      },
      onUpdateTabViewState: tabStore.updateTabViewState,
      onChangeDiffViewMode: tabStore.updateDiffTabViewMode,
      onPinTab: tabStore.pinTab,
      onOpenSnapshotTab: tabStore.openSnapshotTab,
      onUpdateSnapshotScrollTop: tabStore.updateSnapshotTabScrollTop
    }),
    [canDetachToNewWindow, reopenBufferWithEncoding, syncClient, tabDragController, tabStore]
  )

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
    paneActions
  }
}
