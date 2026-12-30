import {
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import type { DocumentFindBarProps } from '../components/DocumentFindBar'
import {
  createDefaultDocumentFindState,
  createDocumentFindActions,
  dispatchFindBarKeyAction,
  type DocumentFindActionHandlers,
  type DocumentFindCriteria,
  type DocumentFindState
} from '../editor/documentFind'
import {
  areFindSnapshotsEqual,
  buildDocumentFindBarProps,
  createFocusNonceTracker,
  createPaneFindMatchCursor,
  didFindSnapshotActivateOrChange,
  type FindSnapshot,
  isEventFromFindBar,
  type PaneFindMatchCursor,
  resolveActiveMatchIndex,
  stepPaneFindMatchCursor,
  syncPaneFindMatchCursor
} from '../editor/paneFindSession'
import { isDocumentFindShortcut } from '../utils/workspaceSearch'

export interface PaneFindControl extends DocumentFindActionHandlers {
  state: DocumentFindState
  onConsumeFocusNonce: (nonce: number) => boolean
}

export interface PaneFindMatchResultBase {
  matchCount: number
  errorMessage: string | null
  isPending?: boolean
}

export interface UsePaneFindSessionOptions<TMatchResult extends PaneFindMatchResultBase> {
  findControl?: PaneFindControl
  isDisabled?: boolean
  isActive?: boolean
  isShortcutDisabled?: boolean
  enableWindowShortcut?: boolean
  readSelection: () => string | null
  resolveMatches: (criteria: DocumentFindCriteria, isFindActive: boolean) => TMatchResult
  onCloseFocus?: () => void
  onScrollToMatch?: (activeMatchIndex: number, matchResult: TMatchResult) => void
}

export interface UsePaneFindSessionResult<TMatchResult extends PaneFindMatchResultBase> {
  isFindActive: boolean
  criteria: DocumentFindCriteria
  matchResult: TMatchResult
  activeMatchIndex: number
  scrollNonce: number
  findBarProps: DocumentFindBarProps | null
  handleToggle: () => void
  handleKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => boolean
}

const selectionReadersByControl = new WeakMap<PaneFindControl, () => string | null>()

/**
 * Reads the current single-line selection for an externally managed `PaneFindControl`.
 */
export function readPaneControlSelection(control: PaneFindControl): string | null {
  return selectionReadersByControl.get(control)?.() ?? null
}

/**
 * Creates a self-contained local `PaneFindControl` for standalone viewers or shells
 * that need Find Bar state continuity across child mode swaps without an external controller.
 */
export function useLocalPaneFindControl(): PaneFindControl {
  const localNonceRef = useRef(0)
  const localFocusTrackerRef = useRef(createFocusNonceTracker())
  const [localState, setLocalState] = useState<DocumentFindState>(createDefaultDocumentFindState)

  const localActions = useMemo(
    () =>
      createDocumentFindActions(() => {
        localNonceRef.current += 1
        return localNonceRef.current
      }, setLocalState),
    []
  )

  return useMemo<PaneFindControl>(
    () => ({
      state: localState,
      ...localActions,
      onConsumeFocusNonce: (nonce) => localFocusTrackerRef.current.consume(nonce)
    }),
    [localActions, localState]
  )
}

/**
 * Registers a window-level `Ctrl+F`/`Cmd+F` shortcut for standalone (uncontrolled) viewers.
 */
export function useStandaloneFindShortcut({
  enabled,
  isActive,
  onOpen,
  readSelection
}: {
  enabled: boolean
  isActive: boolean
  onOpen: (initialQuery: string | null) => void
  readSelection: () => string | null
}): void {
  const isActiveRef = useRef(enabled && isActive)
  isActiveRef.current = enabled && isActive
  const onOpenRef = useRef(onOpen)
  onOpenRef.current = onOpen
  const readSelectionRef = useRef(readSelection)
  readSelectionRef.current = readSelection

  useEffect(() => {
    if (!enabled) {
      return
    }
    const handleWindowKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || !isActiveRef.current) {
        return
      }
      if (!isDocumentFindShortcut(event)) {
        return
      }
      event.preventDefault()
      onOpenRef.current(isEventFromFindBar(event.target) ? null : readSelectionRef.current())
    }
    window.addEventListener('keydown', handleWindowKeyDown)
    return () => {
      window.removeEventListener('keydown', handleWindowKeyDown)
    }
  }, [enabled])
}

/**
 * Unified Find Bar session hook for `DocumentEditor`, `GitDiffViewer`, and `SnapshotViewer`.
 * Coordinates controlled pane sessions or local fallback state, match cursor clamping/stepping,
 * focus nonce consumption, and `Ctrl+F`/`F3`/`Escape` shortcuts.
 */
export function usePaneFindSession<TMatchResult extends PaneFindMatchResultBase>({
  findControl,
  isDisabled = false,
  isActive = true,
  isShortcutDisabled = false,
  enableWindowShortcut = false,
  readSelection,
  resolveMatches,
  onCloseFocus,
  onScrollToMatch
}: UsePaneFindSessionOptions<TMatchResult>): UsePaneFindSessionResult<TMatchResult> {
  const localControl = useLocalPaneFindControl()

  const activeControl = findControl ?? localControl
  const effectiveState = activeControl.state
  const isFindActive = !isDisabled && effectiveState.isOpen

  const readSelectionRef = useRef(readSelection)
  readSelectionRef.current = readSelection

  useEffect(() => {
    if (!findControl) {
      return
    }
    const reader = (): string | null => readSelectionRef.current()
    selectionReadersByControl.set(findControl, reader)
    return () => {
      if (selectionReadersByControl.get(findControl) === reader) {
        selectionReadersByControl.delete(findControl)
      }
    }
  }, [findControl])

  useStandaloneFindShortcut({
    enabled: !findControl && enableWindowShortcut,
    isActive: isActive && !isDisabled && !isShortcutDisabled,
    onOpen: activeControl.onOpen,
    readSelection
  })

  const criteria = useMemo<DocumentFindCriteria>(
    () => ({
      query: effectiveState.query,
      options: effectiveState.options
    }),
    [effectiveState.options, effectiveState.query]
  )

  const matchResult = useMemo<TMatchResult>(
    () => resolveMatches(criteria, isFindActive),
    [criteria, isFindActive, resolveMatches]
  )

  const currentSnapshot = useMemo<FindSnapshot>(
    () => ({
      isOpen: isFindActive,
      criteria
    }),
    [criteria, isFindActive]
  )

  const [matchCursor, setMatchCursor] = useState<PaneFindMatchCursor>(createPaneFindMatchCursor)

  const isPending = Boolean(matchResult.isPending)
  const resolvedActiveMatchIndex = resolveActiveMatchIndex({
    isFindActive,
    isPending,
    criteriaActivatedOrChanged: didFindSnapshotActivateOrChange(
      matchCursor.snapshot,
      currentSnapshot
    ),
    snapshotsEqual: areFindSnapshotsEqual(matchCursor.snapshot, currentSnapshot),
    hasQuery: criteria.query.length > 0,
    cursorIndex: matchCursor.index,
    matchCount: matchResult.matchCount
  })

  useLayoutEffect(() => {
    setMatchCursor((prev) => {
      const next = syncPaneFindMatchCursor(prev, currentSnapshot, {
        matchCount: matchResult.matchCount,
        isPending
      })
      return next
    })
  }, [currentSnapshot, isPending, matchResult.matchCount])

  const lastScrolledNonceRef = useRef(0)
  useLayoutEffect(() => {
    if (
      !onScrollToMatch ||
      matchCursor.scrollNonce <= 0 ||
      matchCursor.scrollNonce === lastScrolledNonceRef.current
    ) {
      return
    }
    if (resolvedActiveMatchIndex < 0 || resolvedActiveMatchIndex >= matchResult.matchCount) {
      return
    }
    lastScrolledNonceRef.current = matchCursor.scrollNonce
    onScrollToMatch(resolvedActiveMatchIndex, matchResult)
  }, [matchCursor.scrollNonce, matchResult, onScrollToMatch, resolvedActiveMatchIndex])

  const stepMatch = useCallback(
    (direction: 'next' | 'prev'): void => {
      if (!isFindActive || matchResult.matchCount <= 0) {
        return
      }
      setMatchCursor((prev) =>
        stepPaneFindMatchCursor(prev, currentSnapshot, matchResult.matchCount, direction)
      )
    },
    [currentSnapshot, isFindActive, matchResult.matchCount]
  )

  const handleNextMatch = useCallback((): void => {
    stepMatch('next')
  }, [stepMatch])

  const handlePreviousMatch = useCallback((): void => {
    stepMatch('prev')
  }, [stepMatch])

  const handleClose = useCallback((): void => {
    activeControl.onClose()
    onCloseFocus?.()
  }, [activeControl, onCloseFocus])

  const handleToggle = useCallback((): void => {
    if (!isDisabled) {
      activeControl.onToggle()
    }
  }, [activeControl, isDisabled])

  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>): boolean => {
      if (isDocumentFindShortcut(event)) {
        event.preventDefault()
        event.stopPropagation()
        if (!isDisabled) {
          activeControl.onOpen(isEventFromFindBar(event.target) ? null : readSelectionRef.current())
        }
        return true
      }

      if (isFindActive && !event.defaultPrevented) {
        return dispatchFindBarKeyAction(
          event,
          { allowEnter: false },
          {
            onNextMatch: handleNextMatch,
            onPreviousMatch: handlePreviousMatch,
            onClose: handleClose
          }
        )
      }

      return false
    },
    [activeControl, handleClose, handleNextMatch, handlePreviousMatch, isDisabled, isFindActive]
  )

  const findBarProps = useMemo(
    () =>
      buildDocumentFindBarProps({
        isActive: isFindActive,
        state: effectiveState,
        matchCount: matchResult.matchCount,
        activeMatchIndex: resolvedActiveMatchIndex,
        errorMessage: matchResult.errorMessage,
        onConsumeFocusNonce: activeControl.onConsumeFocusNonce,
        onQueryChange: activeControl.onChangeQuery,
        onToggleOption: activeControl.onToggleOption,
        onNextMatch: handleNextMatch,
        onPreviousMatch: handlePreviousMatch,
        onClose: handleClose
      }),
    [
      activeControl,
      effectiveState,
      handleClose,
      handleNextMatch,
      handlePreviousMatch,
      isFindActive,
      matchResult.errorMessage,
      matchResult.matchCount,
      resolvedActiveMatchIndex
    ]
  )

  return {
    isFindActive,
    criteria,
    matchResult,
    activeMatchIndex: resolvedActiveMatchIndex,
    scrollNonce: matchCursor.scrollNonce,
    findBarProps,
    handleToggle,
    handleKeyDown
  }
}
