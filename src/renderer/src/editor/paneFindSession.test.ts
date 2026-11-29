import { describe, expect, it, vi } from 'vitest'
import {
  buildDocumentFindBarProps,
  compileViewerFindMatches,
  createFocusNonceTracker,
  createPaneFindMatchCursor,
  resolveActiveMatchIndex,
  stepPaneFindMatchCursor,
  syncPaneFindMatchCursor
} from './paneFindSession'
import {
  applyCloseDocumentFind,
  applyOpenDocumentFind,
  applyQueryDocumentFind,
  applyToggleOptionDocumentFind,
  createDefaultDocumentFindState
} from './documentFind'

describe('paneFindSession public interface', () => {
  it('consumes each positive focus nonce at most once', () => {
    const tracker = createFocusNonceTracker()

    expect(tracker.consume(0)).toBe(false)
    expect(tracker.consume(1)).toBe(true)
    expect(tracker.consume(1)).toBe(false)
    expect(tracker.consume(2)).toBe(true)

    tracker.reset()
    expect(tracker.consume(2)).toBe(true)
  })

  it('activates, resets on criteria change, clamps on shrink, and steps cyclically', () => {
    const initialCursor = createPaneFindMatchCursor()
    expect(initialCursor.index).toBe(-1)
    expect(initialCursor.scrollNonce).toBe(0)

    const openedSnapshot = {
      isOpen: true,
      criteria: {
        query: 'alpha',
        options: { caseSensitive: false, wholeWord: false, useRegex: false }
      }
    }

    // Opening with 3 matches -> index 0, scrollNonce 1
    const afterOpen = syncPaneFindMatchCursor(initialCursor, openedSnapshot, {
      matchCount: 3,
      isPending: false
    })
    expect(afterOpen.index).toBe(0)
    expect(afterOpen.scrollNonce).toBe(1)

    // Step next -> 1, 2, wrap to 0; step prev -> wrap to 2
    const step1 = stepPaneFindMatchCursor(afterOpen, openedSnapshot, 3, 'next')
    expect(step1.index).toBe(1)
    expect(step1.scrollNonce).toBe(2)

    const step2 = stepPaneFindMatchCursor(step1, openedSnapshot, 3, 'next')
    expect(step2.index).toBe(2)

    const stepWrapNext = stepPaneFindMatchCursor(step2, openedSnapshot, 3, 'next')
    expect(stepWrapNext.index).toBe(0)

    const stepWrapPrev = stepPaneFindMatchCursor(stepWrapNext, openedSnapshot, 3, 'prev')
    expect(stepWrapPrev.index).toBe(2)

    // Match count shrinks to 2 -> clamps index 2 down to 1 without bumping scrollNonce
    const afterShrink = syncPaneFindMatchCursor(stepWrapPrev, openedSnapshot, {
      matchCount: 2,
      isPending: false
    })
    expect(afterShrink.index).toBe(1)
    expect(afterShrink.scrollNonce).toBe(stepWrapPrev.scrollNonce)

    // Criteria change with 0 matches -> index -1, scrollNonce unchanged
    const emptyQuerySnapshot = {
      isOpen: true,
      criteria: {
        query: 'missing',
        options: { caseSensitive: false, wholeWord: false, useRegex: false }
      }
    }
    const afterMissing = syncPaneFindMatchCursor(afterShrink, emptyQuerySnapshot, {
      matchCount: 0,
      isPending: false
    })
    expect(afterMissing.index).toBe(-1)
    expect(afterMissing.scrollNonce).toBe(afterShrink.scrollNonce)

    // Closing -> index -1
    const closedSnapshot = { isOpen: false, criteria: emptyQuerySnapshot.criteria }
    const afterClose = syncPaneFindMatchCursor(afterMissing, closedSnapshot, {
      matchCount: 0,
      isPending: false
    })
    expect(afterClose.index).toBe(-1)
    expect(afterClose.snapshot.isOpen).toBe(false)
  })

  it('keeps pending index 0 while async wysiwyg results are pending', () => {
    const initialCursor = createPaneFindMatchCursor()
    const snapshot = {
      isOpen: true,
      criteria: {
        query: 'beta',
        options: { caseSensitive: false, wholeWord: false, useRegex: false }
      }
    }

    const activeIndex = resolveActiveMatchIndex({
      isFindActive: true,
      isPending: true,
      criteriaActivatedOrChanged: true,
      snapshotsEqual: false,
      hasQuery: true,
      cursorIndex: initialCursor.index,
      matchCount: 0
    })
    expect(activeIndex).toBe(0)

    const syncedPending = syncPaneFindMatchCursor(initialCursor, snapshot, {
      matchCount: 0,
      isPending: true
    })
    expect(syncedPending.index).toBe(0)
    expect(syncedPending.scrollNonce).toBe(1)
  })

  it('compiles viewer matches and reports regex syntax errors without throwing', () => {
    const compute = vi.fn((matcher) => matcher.findMatches('Alpha beta alpha'))

    expect(
      compileViewerFindMatches(false, {
        query: 'alpha',
        options: { caseSensitive: false, wholeWord: false, useRegex: false }
      }, compute)
    ).toEqual({ matches: [], matchCount: 0, errorMessage: null })

    expect(
      compileViewerFindMatches(true, {
        query: '',
        options: { caseSensitive: false, wholeWord: false, useRegex: false }
      }, compute)
    ).toEqual({ matches: [], matchCount: 0, errorMessage: null })

    const invalid = compileViewerFindMatches(
      true,
      {
        query: '[[bad',
        options: { caseSensitive: false, wholeWord: false, useRegex: true }
      },
      compute
    )
    expect(invalid.matches).toEqual([])
    expect(invalid.matchCount).toBe(0)
    expect(invalid.errorMessage).toMatch(/정규식/)

    const valid = compileViewerFindMatches(
      true,
      {
        query: 'alpha',
        options: { caseSensitive: false, wholeWord: false, useRegex: false }
      },
      compute
    )
    expect(valid.errorMessage).toBeNull()
    expect(valid.matchCount).toBe(2)
    expect(valid.matches).toHaveLength(2)
  })

  it('assembles DocumentFindBarProps only when active and preserves query/options across close', () => {
    let state = createDefaultDocumentFindState()
    state = applyOpenDocumentFind(state, 1, 'hello')
    state = applyToggleOptionDocumentFind(state, 'caseSensitive')

    const inactiveProps = buildDocumentFindBarProps({
      isActive: false,
      state,
      matchCount: 2,
      activeMatchIndex: 0,
      errorMessage: null,
      onConsumeFocusNonce: () => true,
      onQueryChange: vi.fn(),
      onToggleOption: vi.fn(),
      onNextMatch: vi.fn(),
      onPreviousMatch: vi.fn(),
      onClose: vi.fn()
    })
    expect(inactiveProps).toBeNull()

    const activeProps = buildDocumentFindBarProps({
      isActive: true,
      state,
      matchCount: 2,
      activeMatchIndex: 0,
      errorMessage: null,
      onConsumeFocusNonce: () => true,
      onQueryChange: vi.fn(),
      onToggleOption: vi.fn(),
      onNextMatch: vi.fn(),
      onPreviousMatch: vi.fn(),
      onClose: vi.fn()
    })
    expect(activeProps).not.toBeNull()
    expect(activeProps?.query).toBe('hello')
    expect(activeProps?.options.caseSensitive).toBe(true)
    expect(activeProps?.matchCount).toBe(2)
    expect(activeProps?.activeMatchIndex).toBe(0)

    state = applyQueryDocumentFind(state, 'world')
    state = applyCloseDocumentFind(state)
    expect(state.isOpen).toBe(false)
    expect(state.query).toBe('world')
    expect(state.options.caseSensitive).toBe(true)
  })
})
