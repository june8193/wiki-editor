import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { DocumentBufferSnapshot } from '@shared/documentBuffer'
import { getWorkspacePathKey } from '@shared/workspace'
import {
  applyCloseDocumentFind,
  createDefaultDocumentFindState,
  createDocumentFindActions,
  type DocumentFindState
} from '../editor/documentFind'
import { createFocusNonceTracker, isEventFromFindBar } from '../editor/paneFindSession'
import { isImageDocument } from '../editor/editorModes'
import { getPaneActiveTab, type PaneId, type PaneLayoutState } from '../stores/PaneTabStore'
import { isDocumentFindShortcut, isEventOutsideShell } from '../utils/workspaceSearch'
import { type PaneFindControl, readPaneControlSelection } from './usePaneFindSession'

export interface UsePaneDocumentFindOptions {
  layout: PaneLayoutState
  buffers: DocumentBufferSnapshot
  workspaceRootPath?: string | null
  isShortcutDisabled: boolean
  shellRef: RefObject<HTMLDivElement | null>
}

type PaneFindStateMap = Record<PaneId, DocumentFindState>

function createInitialPaneFindMap(): PaneFindStateMap {
  return {
    primary: createDefaultDocumentFindState(),
    secondary: createDefaultDocumentFindState()
  }
}

/**
 * Manages independent per-pane in-document Find Bar states (`isOpen`, `query`, `options`),
 * window-level `Ctrl+F` fallback routing scoped to the owning window shell, and resets on workspace switch.
 */
export function usePaneDocumentFind({
  layout,
  buffers,
  workspaceRootPath = null,
  isShortcutDisabled,
  shellRef
}: UsePaneDocumentFindOptions) {
  const [paneStates, setPaneStates] = useState<PaneFindStateMap>(createInitialPaneFindMap)
  const focusNonceRef = useRef(0)
  const focusTrackersRef = useRef({
    primary: createFocusNonceTracker(),
    secondary: createFocusNonceTracker()
  })
  const layoutRef = useRef(layout)
  const buffersRef = useRef(buffers)
  const isShortcutDisabledRef = useRef(isShortcutDisabled)
  const prevWorkspaceKeyRef = useRef<string | null>(
    workspaceRootPath ? getWorkspacePathKey(workspaceRootPath) : null
  )

  layoutRef.current = layout
  buffersRef.current = buffers
  isShortcutDisabledRef.current = isShortcutDisabled

  useEffect(() => {
    const nextKey = workspaceRootPath ? getWorkspacePathKey(workspaceRootPath) : null
    const prevKey = prevWorkspaceKeyRef.current
    prevWorkspaceKeyRef.current = nextKey
    if (prevKey !== null && nextKey !== prevKey) {
      focusTrackersRef.current.primary.reset()
      focusTrackersRef.current.secondary.reset()
      setPaneStates(createInitialPaneFindMap())
    }
  }, [workspaceRootPath])

  useEffect(() => {
    setPaneStates((prev) => {
      let nextPrimary = prev.primary
      let nextSecondary = prev.secondary
      if (layout.panes.primary.tabs.length === 0) {
        nextPrimary = applyCloseDocumentFind(prev.primary)
      }
      if (
        layout.panes.secondary.tabs.length === 0 &&
        (prev.secondary.isOpen || prev.secondary.query.length > 0)
      ) {
        focusTrackersRef.current.secondary.reset()
        nextSecondary = createDefaultDocumentFindState()
      }
      if (nextPrimary === prev.primary && nextSecondary === prev.secondary) {
        return prev
      }
      return {
        primary: nextPrimary,
        secondary: nextSecondary
      }
    })
  }, [layout.panes.primary.tabs.length, layout.panes.secondary.tabs.length])

  const updatePaneState = useCallback(
    (paneId: PaneId, updater: (current: DocumentFindState) => DocumentFindState): void => {
      setPaneStates((prev) => {
        const current = prev[paneId]
        const next = updater(current)
        if (next === current) return prev
        return {
          ...prev,
          [paneId]: next
        }
      })
    },
    []
  )

  const nextFocusNonce = useCallback((): number => {
    focusNonceRef.current += 1
    return focusNonceRef.current
  }, [])

  const paneActions = useMemo(
    () => ({
      primary: createDocumentFindActions(nextFocusNonce, (updater) =>
        updatePaneState('primary', updater)
      ),
      secondary: createDocumentFindActions(nextFocusNonce, (updater) =>
        updatePaneState('secondary', updater)
      )
    }),
    [nextFocusNonce, updatePaneState]
  )

  const consumeFocusNonce = useCallback(
    (paneId: PaneId, nonce: number): boolean => focusTrackersRef.current[paneId].consume(nonce),
    []
  )

  const buildPaneFindControl = useCallback(
    (paneId: PaneId): PaneFindControl => ({
      state: paneStates[paneId],
      ...paneActions[paneId],
      onConsumeFocusNonce: (nonce) => consumeFocusNonce(paneId, nonce)
    }),
    [consumeFocusNonce, paneActions, paneStates]
  )

  const primaryFindControl = useMemo(
    () => buildPaneFindControl('primary'),
    [buildPaneFindControl]
  )
  const secondaryFindControl = useMemo(
    () => buildPaneFindControl('secondary'),
    [buildPaneFindControl]
  )

  const controlsRef = useRef<Record<PaneId, PaneFindControl>>({
    primary: primaryFindControl,
    secondary: secondaryFindControl
  })
  controlsRef.current = {
    primary: primaryFindControl,
    secondary: secondaryFindControl
  }

  useEffect(() => {
    const handleWindowKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || isShortcutDisabledRef.current) {
        return
      }
      if (!isDocumentFindShortcut(event)) {
        return
      }

      if (isEventOutsideShell(event.target, shellRef.current)) {
        return
      }

      const activePaneId = layoutRef.current.activePaneId
      const activeTab = getPaneActiveTab(layoutRef.current.panes[activePaneId])
      if (!activeTab) {
        return
      }

      event.preventDefault()
      if (activeTab.kind === 'document') {
        const activeBuffer = buffersRef.current[activeTab.bufferKey]
        if (!activeBuffer || isImageDocument(activeBuffer)) {
          return
        }
      } else if (activeTab.kind !== 'diff' && activeTab.kind !== 'snapshot') {
        return
      }

      const selectedText = isEventFromFindBar(event.target)
        ? null
        : readPaneControlSelection(controlsRef.current[activePaneId])
      controlsRef.current[activePaneId].onOpen(selectedText)
    }

    window.addEventListener('keydown', handleWindowKeyDown)
    return () => {
      window.removeEventListener('keydown', handleWindowKeyDown)
    }
  }, [shellRef])

  const getPaneFindControl = useCallback(
    (paneId: PaneId): PaneFindControl =>
      paneId === 'secondary' ? secondaryFindControl : primaryFindControl,
    [primaryFindControl, secondaryFindControl]
  )

  return {
    getPaneFindControl
  }
}
