import {
  compileSearchMatcher,
  type CompiledSearchMatcher,
  type SearchMatchOptions
} from '@shared/search'
import type { DocumentFindBarProps } from '../components/DocumentFindBar'
import {
  areDocumentFindCriteriaEqual,
  clampActiveMatchIndex,
  type DocumentFindCriteria,
  type DocumentFindState,
  scrollMatchElementIntoView,
  stepActiveMatchIndex
} from './documentFind'
import { DEFAULT_SEARCH_MATCH_OPTIONS } from '@shared/search'
import type { FindHighlightSpan } from './symbolHoverDom'

export interface FindSnapshot {
  isOpen: boolean
  criteria: DocumentFindCriteria
}

export interface PaneFindMatchCursor {
  index: number
  scrollNonce: number
  snapshot: FindSnapshot
}

export interface PaneFindMatchSummary {
  matchCount: number
  isPending?: boolean
}

export interface FocusNonceTracker {
  consume: (nonce: number) => boolean
  reset: () => void
}

/**
 * Creates a one-shot focus-nonce tracker so each `focusRequest.nonce` is consumed at most once.
 */
export function createFocusNonceTracker(): FocusNonceTracker {
  let lastHandledNonce = 0
  return {
    consume(nonce: number): boolean {
      if (nonce === 0 || lastHandledNonce === nonce) {
        return false
      }
      lastHandledNonce = nonce
      return true
    },
    reset(): void {
      lastHandledNonce = 0
    }
  }
}

/**
 * Creates the initial match cursor for a closed pane find session.
 */
export function createPaneFindMatchCursor(): PaneFindMatchCursor {
  return {
    index: -1,
    scrollNonce: 0,
    snapshot: {
      isOpen: false,
      criteria: { query: '', options: { ...DEFAULT_SEARCH_MATCH_OPTIONS } }
    }
  }
}

/**
 * Returns true when the find session transitioned from closed to open, or its criteria changed while open.
 */
export function didFindSnapshotActivateOrChange(prev: FindSnapshot, next: FindSnapshot): boolean {
  if (!prev.isOpen && next.isOpen) {
    return true
  }
  return next.isOpen && !areDocumentFindCriteriaEqual(prev.criteria, next.criteria)
}

/**
 * Returns true when two `FindSnapshot` values have identical open state and search criteria.
 */
export function areFindSnapshotsEqual(a: FindSnapshot, b: FindSnapshot): boolean {
  return a.isOpen === b.isOpen && areDocumentFindCriteriaEqual(a.criteria, b.criteria)
}

/**
 * Computes the effective active match index for the current render before cursor effects flush.
 */
export function resolveActiveMatchIndex(params: {
  isFindActive: boolean
  isPending: boolean
  criteriaActivatedOrChanged: boolean
  snapshotsEqual: boolean
  hasQuery: boolean
  cursorIndex: number
  matchCount: number
}): number {
  if (!params.isFindActive) {
    return -1
  }
  if (params.isPending) {
    if (!params.criteriaActivatedOrChanged && params.cursorIndex >= 0) {
      return params.cursorIndex
    }
    return params.hasQuery ? 0 : -1
  }
  if (!params.snapshotsEqual) {
    return params.matchCount > 0 ? 0 : -1
  }
  return clampActiveMatchIndex(params.cursorIndex, params.matchCount)
}

/**
 * Synchronizes the pane find match cursor with the latest snapshot and match summary,
 * resetting to index 0 on activation/criteria change and clamping when match count shrinks.
 */
export function syncPaneFindMatchCursor(
  cursor: PaneFindMatchCursor,
  currentSnapshot: FindSnapshot,
  summary: PaneFindMatchSummary
): PaneFindMatchCursor {
  const isPending = Boolean(summary.isPending)
  if (didFindSnapshotActivateOrChange(cursor.snapshot, currentSnapshot)) {
    const hasPendingOrMatches = isPending
      ? currentSnapshot.criteria.query.length > 0
      : summary.matchCount > 0
    return {
      index: hasPendingOrMatches ? 0 : -1,
      scrollNonce: hasPendingOrMatches ? cursor.scrollNonce + 1 : cursor.scrollNonce,
      snapshot: currentSnapshot
    }
  }

  if (cursor.snapshot.isOpen && !currentSnapshot.isOpen) {
    return {
      ...cursor,
      index: -1,
      snapshot: currentSnapshot
    }
  }

  if (!isPending) {
    const nextIndex = resolveActiveMatchIndex({
      isFindActive: currentSnapshot.isOpen,
      isPending: false,
      criteriaActivatedOrChanged: false,
      snapshotsEqual: areFindSnapshotsEqual(cursor.snapshot, currentSnapshot),
      hasQuery: currentSnapshot.criteria.query.length > 0,
      cursorIndex: cursor.index,
      matchCount: summary.matchCount
    })
    if (nextIndex !== cursor.index) {
      return {
        ...cursor,
        index: nextIndex,
        snapshot: currentSnapshot
      }
    }
  }

  return cursor
}

/**
 * Steps the pane find match cursor cyclically forward or backward and bumps `scrollNonce`.
 */
export function stepPaneFindMatchCursor(
  cursor: PaneFindMatchCursor,
  currentSnapshot: FindSnapshot,
  matchCount: number,
  direction: 'next' | 'prev'
): PaneFindMatchCursor {
  if (!currentSnapshot.isOpen || matchCount <= 0) {
    return cursor
  }
  const activeIndex = clampActiveMatchIndex(cursor.index, matchCount)
  return {
    index: stepActiveMatchIndex(activeIndex, matchCount, direction),
    scrollNonce: cursor.scrollNonce + 1,
    snapshot: currentSnapshot
  }
}

/**
 * Compiles `criteria` into a search matcher and runs `computeMatches`, returning structured regex errors.
 */
export function compileViewerFindMatches<TMatch>(
  isOpen: boolean,
  criteria: DocumentFindCriteria,
  computeMatches: (matcher: CompiledSearchMatcher) => TMatch[]
): { matches: TMatch[]; matchCount: number; errorMessage: string | null } {
  if (!isOpen || criteria.query.length === 0) {
    return { matches: [], matchCount: 0, errorMessage: null }
  }
  const compiled = compileSearchMatcher(criteria.query, criteria.options)
  if (!compiled.ok) {
    return { matches: [], matchCount: 0, errorMessage: compiled.error }
  }
  const matches = computeMatches(compiled.matcher)
  return {
    matches,
    matchCount: matches.length,
    errorMessage: null
  }
}

/**
 * Groups flat viewer find matches into per-line or per-cell `FindHighlightSpan[]` arrays.
 */
export function groupFindHighlightsByKey<
  TMatch extends { start: number; end: number },
  TKey
>(
  matches: readonly TMatch[],
  activeMatchIndex: number,
  getKey: (match: TMatch) => TKey
): Map<TKey, FindHighlightSpan[]> {
  const map = new Map<TKey, FindHighlightSpan[]>()
  for (let i = 0; i < matches.length; i += 1) {
    const match = matches[i]
    const key = getKey(match)
    let list = map.get(key)
    if (!list) {
      list = []
      map.set(key, list)
    }
    list.push({ from: match.start, to: match.end, isActive: i === activeMatchIndex })
  }
  return map
}

/**
 * Returns true when a keyboard event target is inside the floating `.document-find-bar` element.
 */
export function isEventFromFindBar(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('.document-find-bar') !== null
}

/**
 * Scrolls the active `.viewer-search-match.is-active` element (or `fallbackTarget`) into view inside `container`.
 */
export function scrollActiveViewerMatchIntoView(
  container: HTMLElement | null,
  fallbackTarget: Element | null = null
): void {
  const targetEl = container?.querySelector('.viewer-search-match.is-active') ?? fallbackTarget
  if (targetEl) {
    scrollMatchElementIntoView(targetEl, container)
  }
}

/**
 * Assembles `DocumentFindBarProps` when the find session is active, or `null` when hidden/disabled.
 */
export function buildDocumentFindBarProps(params: {
  isActive: boolean
  state: DocumentFindState
  matchCount: number
  activeMatchIndex: number
  errorMessage: string | null
  onConsumeFocusNonce?: (nonce: number) => boolean
  onQueryChange: (nextQuery: string) => void
  onToggleOption: (optionKey: keyof SearchMatchOptions) => void
  onNextMatch: () => void
  onPreviousMatch: () => void
  onClose: () => void
}): DocumentFindBarProps | null {
  if (!params.isActive) {
    return null
  }
  return {
    query: params.state.query,
    options: params.state.options,
    matchCount: params.matchCount,
    activeMatchIndex: params.activeMatchIndex,
    errorMessage: params.errorMessage,
    focusRequest: params.state.focusRequest,
    onConsumeFocusNonce: params.onConsumeFocusNonce,
    onQueryChange: params.onQueryChange,
    onToggleOption: params.onToggleOption,
    onNextMatch: params.onNextMatch,
    onPreviousMatch: params.onPreviousMatch,
    onClose: params.onClose
  }
}
