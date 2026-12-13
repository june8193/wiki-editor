import { describe, expect, it, vi } from 'vitest'
import {
  canAcceptIncomingSplitDrop,
  canSplitWithTab,
  type DiffTabItem,
  normalizeSplitRatio,
  PaneTabStore,
  type PaneTabTransition
} from './PaneTabStore'

describe('PaneTabStore', () => {
  it('opens tabs, deduplicates within a pane, switches active tab, and selects neighbor on close', () => {
    const store = new PaneTabStore()
    const listener = vi.fn()
    store.subscribe(listener)

    const t1 = store.openTab('c:/wiki/a.md')
    const t2 = store.openTab('c:/wiki/b.md')
    const t3 = store.openTab('c:/wiki/c.md')

    expect(
      store.getSnapshot().panes.primary.tabs.map((t) => (t.kind === 'document' ? t.bufferKey : ''))
    ).toEqual([
      'c:/wiki/a.md',
      'c:/wiki/b.md',
      'c:/wiki/c.md'
    ])
    expect(store.getSnapshot().panes.primary.activeTabId).toBe(t3.id)

    // Opening a.md again in same pane focuses t1 instead of creating duplicate
    const refocused = store.openTab('c:/wiki/a.md')
    expect(refocused.id).toBe(t1.id)
    expect(store.getSnapshot().panes.primary.tabs).toHaveLength(3)
    expect(store.getSnapshot().panes.primary.activeTabId).toBe(t1.id)

    // Activate middle tab t2, then close it -> selects right neighbor t3
    store.activateTab('primary', t2.id)
    const result = store.closeTab('primary', t2.id)
    expect(result?.isLastReferenceForBuffer).toBe(true)
    expect(store.getSnapshot().panes.primary.tabs.map((t) => t.id)).toEqual([t1.id, t3.id])
    expect(store.getSnapshot().panes.primary.activeTabId).toBe(t3.id)
    expect(listener).toHaveBeenCalled()
  })

  it('supports split mode transitions, clamped ratio, independent same-file tabs, move/duplicate, and auto-collapse', () => {
    const store = new PaneTabStore()

    const p1 = store.openTab('c:/wiki/shared.md')
    const p2 = store.openTab('c:/wiki/other.md')
    expect(store.getSnapshot().splitMode).toBe('single')

    // Duplicate shared.md to secondary pane auto-opens horizontal split
    const s1 = store.duplicateTabToOtherPane('primary', p1.id)
    expect(s1).not.toBeNull()
    expect(store.getSnapshot().splitMode).toBe('horizontal')
    expect(store.getSnapshot().panes.secondary.tabs).toHaveLength(1)
    expect(s1!.id).not.toBe(p1.id)
    expect(s1).toMatchObject({ kind: 'document', bufferKey: 'c:/wiki/shared.md' })

    // Closing one reference leaves isLastReferenceForBuffer = false because primary still holds shared.md
    expect(store.hasOtherTabForBuffer('c:/wiki/shared.md', s1!.id)).toBe(true)

    // Toggle vertical split and clamp split ratio to [0.15, 0.85]
    store.setSplitMode('vertical')
    expect(store.getSnapshot().splitMode).toBe('vertical')
    store.setSplitRatio(0.02)
    expect(store.getSnapshot().splitRatio).toBe(0.15)
    store.setSplitRatio(0.99)
    expect(store.getSnapshot().splitRatio).toBe(0.85)

    // Move other.md from primary to secondary at index 0
    store.moveTab('primary', 'secondary', p2.id, 0)
    expect(store.getSnapshot().panes.primary.tabs.map((t) => t.id)).toEqual([p1.id])
    expect(store.getSnapshot().panes.secondary.tabs.map((t) => t.id)).toEqual([p2.id, s1!.id])

    // Closing both tabs in secondary auto-collapses back to single mode
    store.closeTab('secondary', s1!.id)
    expect(store.getSnapshot().splitMode).toBe('vertical')
    store.closeTab('secondary', p2.id)
    expect(store.getSnapshot().splitMode).toBe('single')
    expect(store.getSnapshot().activePaneId).toBe('primary')
  })

  it('stores independent mode, cursor, and scrollTop per tab and handles renames/deletes/collapse merge', () => {
    const store = new PaneTabStore()

    const primaryTab = store.openTab('c:/wiki/doc.md')
    const secondaryTab = store.duplicateTabToOtherPane('primary', primaryTab.id)!

    store.updateTabViewState('primary', primaryTab.id, {
      mode: 'raw',
      cursor: { selectionStart: 10, selectionEnd: 15 },
      scrollTop: 120
    })
    store.updateTabViewState('secondary', secondaryTab.id, {
      mode: 'preview',
      cursor: { selectionStart: 2, selectionEnd: 2 },
      scrollTop: 340
    })

    const snap = store.getSnapshot()
    expect(snap.panes.primary.tabs[0]).toMatchObject({
      mode: 'raw',
      cursor: { selectionStart: 10, selectionEnd: 15 },
      scrollTop: 120
    })
    expect(snap.panes.secondary.tabs[0]).toMatchObject({
      mode: 'preview',
      cursor: { selectionStart: 2, selectionEnd: 2 },
      scrollTop: 340
    })

    // Rename updates bufferKey in both panes without losing per-tab view state
    store.remapBufferKeys([{ oldKey: 'c:/wiki/doc.md', newKey: 'c:/wiki/renamed.md' }])
    expect(store.getSnapshot().panes.primary.tabs[0]).toMatchObject({ bufferKey: 'c:/wiki/renamed.md' })
    expect(store.getSnapshot().panes.secondary.tabs[0]).toMatchObject({
      bufferKey: 'c:/wiki/renamed.md',
      mode: 'preview'
    })

    // Open unique file in secondary then collapse to single -> merges unique tab into primary
    const extraTab = store.openTab('c:/wiki/extra.md', { paneId: 'secondary' })
    store.setSplitMode('single')
    expect(store.getSnapshot().splitMode).toBe('single')
    expect(
      store.getSnapshot().panes.primary.tabs.map((t) => (t.kind === 'document' ? t.bufferKey : ''))
    ).toEqual([
      'c:/wiki/renamed.md',
      'c:/wiki/extra.md'
    ])
    expect(store.getSnapshot().panes.secondary.tabs).toHaveLength(0)

    // Delete closes matching tabs across panes
    store.closeTabsByBufferKeys(['c:/wiki/extra.md'])
    expect(store.getSnapshot().panes.primary.tabs.map((t) => t.id)).toEqual([primaryTab.id])
    expect(extraTab.bufferKey).toBe('c:/wiki/extra.md')
  })

  it('preserves secondary active tab focus when collapsing to single mode (including deduplicated buffers)', () => {
    const store = new PaneTabStore()

    const primaryDoc = store.openTab('c:/wiki/a.md')
    const sharedPrimary = store.openTab('c:/wiki/shared.md')
    store.activateTab('primary', primaryDoc.id)

    const secondaryUnique = store.openTab('c:/wiki/sec.md', { paneId: 'secondary' })
    expect(store.getSnapshot().activePaneId).toBe('secondary')

    // Case 1: active secondary tab is unique -> promoted to primary and focused
    store.setSplitMode('single')
    expect(store.getSnapshot().splitMode).toBe('single')
    expect(store.getSnapshot().activePaneId).toBe('primary')
    expect(store.getSnapshot().panes.primary.activeTabId).toBe(secondaryUnique.id)
    expect(store.getSnapshot().panes.secondary.tabs).toHaveLength(0)

    // Case 2: active secondary tab shares bufferKey with a primary tab -> primary matching tab gets focused
    store.activateTab('primary', primaryDoc.id)
    const duplicated = store.duplicateTabToOtherPane('primary', sharedPrimary.id)!
    store.activateTab('secondary', duplicated.id)
    expect(store.getSnapshot().activePaneId).toBe('secondary')

    store.setSplitMode('single')
    expect(store.getSnapshot().splitMode).toBe('single')
    expect(store.getSnapshot().panes.primary.activeTabId).toBe(sharedPrimary.id)
    expect(store.getSnapshot().panes.primary.tabs).not.toHaveLength(0)
  })

  it('blocks moving the sole primary tab to secondary in single mode, but promotes secondary when emptying primary in split mode', () => {
    const store = new PaneTabStore()

    const sole = store.openTab('c:/wiki/sole.md')
    expect(store.getSnapshot().splitMode).toBe('single')

    // Attempting to move the sole primary tab to secondary in single mode is a no-op
    store.moveTab('primary', 'secondary', sole.id)
    expect(store.getSnapshot().splitMode).toBe('single')
    expect(store.getSnapshot().panes.primary.tabs.map((t) => t.id)).toEqual([sole.id])
    expect(store.getSnapshot().panes.secondary.tabs).toHaveLength(0)

    // In split mode, moving primary's last tab to secondary promotes secondary into primary & collapses to single
    const sec = store.openTab('c:/wiki/sec.md', { paneId: 'secondary' })
    expect(store.getSnapshot().splitMode).toBe('horizontal')

    store.moveTab('primary', 'secondary', sole.id)
    const snap = store.getSnapshot()
    expect(snap.splitMode).toBe('single')
    expect(snap.activePaneId).toBe('primary')
    expect(snap.panes.primary.tabs.map((t) => t.id)).toEqual([sec.id, sole.id])
    expect(snap.panes.primary.activeTabId).toBe(sole.id)
    expect(snap.panes.secondary.tabs).toHaveLength(0)
  })

  it('emits authoritative domain transitions and treats duplicate-to-existing as focus switch instead of duplicate', () => {
    const transitions: PaneTabTransition[] = []
    const store = new PaneTabStore({
      onTransition: (transition) => {
        transitions.push(transition)
      }
    })

    const primaryAlpha = store.openTab('c:/wiki/alpha.md')
    store.openTab('c:/wiki/alpha.md') // already active in primary -> no transition

    const duplicatedAlpha = store.duplicateTabToOtherPane('primary', primaryAlpha.id)
    expect(duplicatedAlpha).not.toBeNull()

    // Focus back to primary via activateTab even though primaryAlpha is already primary.activeTabId
    store.activateTab('primary', primaryAlpha.id)

    // Duplicate again while secondary already has alpha.md -> switches focus, NOT tab-duplicated
    store.duplicateTabToOtherPane('primary', primaryAlpha.id)
    // Repeating when secondary is already active with alpha.md -> no-op
    store.duplicateTabToOtherPane('primary', primaryAlpha.id)

    // Cursor/scroll updates emit no transition; mode changes emit editor-mode-changed
    store.updateTabViewState('secondary', duplicatedAlpha!.id, {
      cursor: { selectionStart: 3, selectionEnd: 3 }
    })
    store.updateTabViewState('secondary', duplicatedAlpha!.id, { mode: 'preview' })

    const beta = store.openTab('c:/wiki/beta.md', { paneId: 'primary' })
    store.moveTab('primary', 'secondary', beta.id, 0)
    store.closeTab('secondary', duplicatedAlpha!.id)
    store.closeTab('secondary', beta.id)

    expect(
      transitions.map((t) =>
        t.type === 'split-mode-changed'
          ? `${t.type}:${t.from}->${t.to}`
          : t.type === 'editor-mode-changed'
            ? `${t.type}:${t.from}->${t.to}`
            : `${t.type}`
      )
    ).toEqual([
      'tab-opened',
      'tab-duplicated',
      'split-mode-changed:single->horizontal',
      'tab-switched',
      'tab-switched',
      'editor-mode-changed:raw->preview',
      'tab-opened',
      'tab-moved',
      'tab-closed',
      'tab-closed',
      'split-mode-changed:horizontal->single'
    ])
  })

  it('splits into vertical or horizontal mode when splitting a tab from single mode via splitWithTab', () => {
    const store = new PaneTabStore()
    const a = store.openTab('c:/wiki/a.md')

    // Sole tab in single mode cannot split
    expect(canSplitWithTab(store.getSnapshot())).toBe(false)
    store.splitWithTab('primary', a.id, 'vertical')
    expect(store.getSnapshot().splitMode).toBe('single')
    expect(store.getSnapshot().panes.primary.tabs.map((t) => t.id)).toEqual([a.id])
    expect(store.getSnapshot().panes.secondary.tabs).toHaveLength(0)

    // With 2+ tabs, splitWithTab('primary', b.id, 'vertical') opens vertical split with moved tab focused in secondary
    const b = store.openTab('c:/wiki/b.md')
    expect(canSplitWithTab(store.getSnapshot())).toBe(true)
    store.splitWithTab('primary', b.id, 'vertical')

    let snap = store.getSnapshot()
    expect(snap.splitMode).toBe('vertical')
    expect(snap.activePaneId).toBe('secondary')
    expect(snap.panes.primary.tabs.map((t) => t.id)).toEqual([a.id])
    expect(snap.panes.primary.activeTabId).toBe(a.id)
    expect(snap.panes.secondary.tabs.map((t) => t.id)).toEqual([b.id])
    expect(snap.panes.secondary.activeTabId).toBe(b.id)

    // Collapsing back to single and splitting with 'horizontal' opens horizontal split
    store.closeTab('secondary', b.id)
    const c = store.openTab('c:/wiki/c.md')
    store.splitWithTab('primary', c.id, 'horizontal')
    snap = store.getSnapshot()
    expect(snap.splitMode).toBe('horizontal')
    expect(snap.panes.primary.tabs.map((t) => t.id)).toEqual([a.id])
    expect(snap.panes.secondary.tabs.map((t) => t.id)).toEqual([c.id])
  })

  it('switches split orientation in split mode via splitWithTab without emptying either pane', () => {
    const store = new PaneTabStore()
    const a = store.openTab('c:/wiki/a.md')
    const b = store.openTab('c:/wiki/b.md')
    const c = store.openTab('c:/wiki/c.md')

    // Start horizontal split: primary=[a, b], secondary=[c]
    store.splitWithTab('primary', c.id, 'horizontal')
    expect(store.getSnapshot().splitMode).toBe('horizontal')

    // 1) Primary has 2+ tabs -> splitWithTab('primary', b.id, 'vertical') moves tab to secondary and switches mode
    store.splitWithTab('primary', b.id, 'vertical')
    let snap = store.getSnapshot()
    expect(snap.splitMode).toBe('vertical')
    expect(snap.activePaneId).toBe('secondary')
    expect(snap.panes.primary.tabs.map((t) => t.id)).toEqual([a.id])
    expect(snap.panes.secondary.tabs.map((t) => t.id)).toEqual([c.id, b.id])
    expect(snap.panes.secondary.activeTabId).toBe(b.id)

    // 2) Primary has only 1 tab -> switching to 'horizontal' keeps both panes non-empty and switches mode
    expect(canSplitWithTab(store.getSnapshot())).toBe(true)
    store.splitWithTab('primary', a.id, 'horizontal')
    snap = store.getSnapshot()
    expect(snap.splitMode).toBe('horizontal')
    expect(snap.activePaneId).toBe('primary')
    expect(snap.panes.primary.tabs.map((t) => t.id)).toEqual([a.id])
    expect(snap.panes.primary.activeTabId).toBe(a.id)
    expect(snap.panes.secondary.tabs.map((t) => t.id)).toEqual([c.id, b.id])

    // 3) Dragging from secondary -> preserves secondary tab order, focuses dragged tab, and switches mode
    store.splitWithTab('secondary', c.id, 'vertical')
    snap = store.getSnapshot()
    expect(snap.splitMode).toBe('vertical')
    expect(snap.activePaneId).toBe('secondary')
    expect(snap.panes.secondary.tabs.map((t) => t.id)).toEqual([c.id, b.id])
    expect(snap.panes.secondary.activeTabId).toBe(c.id)

    // 4) Empty secondary guard: if secondary is empty, orientation switch from sole primary tab is a no-op
    const singlePaneStore = new PaneTabStore()
    const sole = singlePaneStore.openTab('c:/wiki/sole.md')
    singlePaneStore.setSplitMode('horizontal')
    expect(canSplitWithTab(singlePaneStore.getSnapshot())).toBe(false)
    singlePaneStore.splitWithTab('primary', sole.id, 'vertical')
    expect(singlePaneStore.getSnapshot().splitMode).toBe('horizontal')
    expect(singlePaneStore.getSnapshot().panes.primary.tabs.map((t) => t.id)).toEqual([sole.id])
    expect(singlePaneStore.getSnapshot().panes.secondary.tabs).toHaveLength(0)
  })

  it('opens, replaces in active pane, duplicates, moves, toggles view mode, and closes diff tabs cleanly', () => {
    const store = new PaneTabStore()
    const docTab = store.openTab('c:/wiki/readme.md')

    const diffTab1 = store.openDiffTab({ kind: 'unstaged', path: 'docs/a.md', status: 'M' })
    expect(diffTab1.kind).toBe('diff')
    expect(diffTab1.diff).toEqual({
      request: { kind: 'unstaged', path: 'docs/a.md', status: 'M' },
      viewMode: 'side-by-side',
      isPreview: true
    })
    expect(store.getSnapshot().panes.primary.tabs).toHaveLength(2)
    expect(store.getSnapshot().panes.primary.activeTabId).toBe(diffTab1.id)

    store.updateDiffTabViewMode('primary', diffTab1.id, 'inline')
    expect(store.getTab('primary', diffTab1.id)).toMatchObject({
      kind: 'diff',
      diff: { viewMode: 'inline' }
    })

    // Opening another diff in same active pane replaces the diff tab instead of adding a third tab
    const diffTabReplaced = store.openDiffTab({ kind: 'staged', path: 'docs/b.md', status: 'A' })
    expect(diffTabReplaced.id).toBe(diffTab1.id)
    expect(store.getSnapshot().panes.primary.tabs).toHaveLength(2)
    expect(diffTabReplaced.diff).toEqual({
      request: { kind: 'staged', path: 'docs/b.md', status: 'A' },
      viewMode: 'inline',
      isPreview: true
    })

    // Moving diff tab to secondary keeps secondary diff tab isolated when primary opens a new diff tab
    store.moveTab('primary', 'secondary', diffTabReplaced.id)
    expect(store.getSnapshot().splitMode).toBe('horizontal')
    expect(store.getSnapshot().panes.secondary.tabs.map((t) => t.id)).toEqual([diffTabReplaced.id])

    store.focusPane('primary')
    const primaryDiff = store.openDiffTab({ kind: 'unstaged', path: 'docs/c.md', status: 'M' })
    expect(primaryDiff.id).not.toBe(diffTabReplaced.id)
    expect(store.getSnapshot().panes.primary.tabs.map((t) => t.id)).toEqual([docTab.id, primaryDiff.id])
    expect(store.getSnapshot().panes.secondary.tabs).toHaveLength(1)
    expect(store.getSnapshot().panes.secondary.tabs[0]).toMatchObject({
      kind: 'diff',
      diff: { request: { kind: 'staged', path: 'docs/b.md', status: 'A' } }
    })

    // Duplicating a diff tab preserves diff metadata and viewMode
    store.updateDiffTabViewMode('primary', primaryDiff.id, 'inline')
    const dupDiff = store.duplicateTabToOtherPane('primary', primaryDiff.id)
    expect(dupDiff).not.toBeNull()
    expect(dupDiff!.kind).toBe('diff')
    expect(store.getSnapshot().panes.secondary.tabs).toHaveLength(2)

    // closeAllDiffTabs closes all diff tabs while preserving document tabs
    store.closeAllDiffTabs()
    expect(store.getSnapshot().splitMode).toBe('single')
    expect(store.getSnapshot().panes.primary.tabs.map((t) => t.id)).toEqual([docTab.id])
    expect(store.getSnapshot().panes.secondary.tabs).toHaveLength(0)
  })

  it('supports split editor mode and per-tab clamped splitPreviewRatio preserved across mode changes without spurious transitions', () => {
    const transitions: PaneTabTransition[] = []
    const store = new PaneTabStore({
      onTransition: (transition) => transitions.push(transition)
    })

    const getDocTab = (paneId: 'primary' | 'secondary', tabId: string) => {
      const tab = store.getTab(paneId, tabId)
      if (tab?.kind !== 'document') {
        throw new Error(`Expected document tab ${tabId} in ${paneId}`)
      }
      return tab
    }

    const tabA = store.openTab('c:/wiki/a.md')
    const tabB = store.openTab('c:/wiki/b.md')
    expect(tabA.splitPreviewRatio).toBe(0.5)
    expect(tabB.splitPreviewRatio).toBe(0.5)

    // Switch tabA to split mode -> emits editor-mode-changed:raw->split
    store.updateTabViewState('primary', tabA.id, { mode: 'split' })
    expect(getDocTab('primary', tabA.id).mode).toBe('split')

    // Adjust splitPreviewRatio within and outside [0.15, 0.85] -> clamped, no transition emitted
    const countBeforeRatio = transitions.length
    store.updateTabViewState('primary', tabA.id, { splitPreviewRatio: 0.05 })
    expect(getDocTab('primary', tabA.id).splitPreviewRatio).toBe(0.15)
    store.updateTabViewState('primary', tabA.id, { splitPreviewRatio: 0.95 })
    expect(getDocTab('primary', tabA.id).splitPreviewRatio).toBe(0.85)
    store.updateTabViewState('primary', tabA.id, { splitPreviewRatio: 0.35 })
    expect(getDocTab('primary', tabA.id).splitPreviewRatio).toBe(0.35)
    expect(transitions).toHaveLength(countBeforeRatio)

    // Switching mode away and back preserves tabA's splitPreviewRatio while tabB remains 0.5
    store.updateTabViewState('primary', tabA.id, { mode: 'raw' })
    store.updateTabViewState('primary', tabA.id, { mode: 'split' })
    expect(getDocTab('primary', tabA.id).splitPreviewRatio).toBe(0.35)
    expect(getDocTab('primary', tabB.id).splitPreviewRatio).toBe(0.5)

    expect(
      transitions
        .filter((t) => t.type === 'editor-mode-changed')
        .map((t) => `${t.from}->${t.to}`)
    ).toEqual(['raw->split', 'split->raw', 'raw->split'])

    expect(normalizeSplitRatio(0.55 + 0.05)).toBe(0.6)
    expect(normalizeSplitRatio(Number.NaN)).toBe(0.5)
    expect(normalizeSplitRatio(0.01)).toBe(0.15)
    expect(normalizeSplitRatio(0.99)).toBe(0.85)
  })

  it('preserves initial cursor and scrollTop options on openTab and reports total tab count across panes', () => {
    const store = new PaneTabStore()
    expect(store.getTotalTabCount()).toBe(0)

    const a = store.openTab('c:/wiki/a.md', {
      mode: 'wysiwyg',
      cursor: { selectionStart: 5, selectionEnd: 12 },
      scrollTop: 210
    })
    expect(a.mode).toBe('wysiwyg')
    expect(a.cursor).toEqual({ selectionStart: 5, selectionEnd: 12 })
    expect(a.scrollTop).toBe(210)
    expect(store.getTotalTabCount()).toBe(1)

    store.openTab('c:/wiki/b.md', { paneId: 'secondary', mode: 'preview' })
    expect(store.getTotalTabCount()).toBe(2)
  })

  it('inserts transferred tabs at specific indices or end, deduplicates by bufferKey per pane, and allows incoming split drop even in 1-tab single mode', () => {
    const store = new PaneTabStore()
    expect(canAcceptIncomingSplitDrop(store.getSnapshot())).toBe(false)

    // Empty window split drop falls back cleanly to primary single pane
    const first = store.acceptTransferredTab(
      {
        bufferKey: 'c:/wiki/alpha.md',
        mode: 'wysiwyg',
        cursor: { selectionStart: 2, selectionEnd: 6 },
        scrollTop: 42
      },
      { kind: 'split', direction: 'horizontal' }
    )
    expect(store.getSnapshot().splitMode).toBe('single')
    expect(store.getSnapshot().panes.primary.tabs.map((t) => t.id)).toEqual([first.id])
    if (first.kind !== 'document') throw new Error('expected document tab')
    expect(first.mode).toBe('wysiwyg')
    expect(first.cursor).toEqual({ selectionStart: 2, selectionEnd: 6 })
    expect(first.scrollTop).toBe(42)

    // Even with 1 tab in single mode, incoming external split drop is allowed (unlike same-window split)
    expect(canSplitWithTab(store.getSnapshot())).toBe(false)
    expect(canAcceptIncomingSplitDrop(store.getSnapshot())).toBe(true)

    // Insert at specific index 0 in primary
    const second = store.acceptTransferredTab(
      {
        bufferKey: 'c:/wiki/beta.md',
        mode: 'preview',
        cursor: { selectionStart: 0, selectionEnd: 0 },
        scrollTop: 100
      },
      { kind: 'pane', paneId: 'primary', targetIndex: 0 }
    )
    expect(
      store.getSnapshot().panes.primary.tabs.map((t) => (t.kind === 'document' ? t.bufferKey : ''))
    ).toEqual(['c:/wiki/beta.md', 'c:/wiki/alpha.md'])
    expect(store.getSnapshot().panes.primary.activeTabId).toBe(second.id)

    // Same bufferKey dropped onto same pane activates existing tab instead of duplicating
    const focused = store.acceptTransferredTab(
      {
        bufferKey: 'c:/wiki/alpha.md',
        mode: 'raw',
        cursor: { selectionStart: 0, selectionEnd: 0 },
        scrollTop: 0
      },
      { kind: 'pane', paneId: 'primary' }
    )
    expect(focused.id).toBe(first.id)
    expect(store.getSnapshot().panes.primary.tabs).toHaveLength(2)
    expect(store.getSnapshot().panes.primary.activeTabId).toBe(first.id)

    // Single-tab target window splits cleanly when accepting external split drop
    const singleStore = new PaneTabStore()
    singleStore.openTab('c:/wiki/main.md')
    const splitTab = singleStore.acceptTransferredTab(
      {
        bufferKey: 'c:/wiki/side.md',
        mode: 'wysiwyg',
        cursor: { selectionStart: 4, selectionEnd: 9 },
        scrollTop: 155
      },
      { kind: 'split', direction: 'vertical' }
    )
    const splitSnap = singleStore.getSnapshot()
    expect(splitSnap.splitMode).toBe('vertical')
    expect(splitSnap.activePaneId).toBe('secondary')
    expect(
      splitSnap.panes.primary.tabs.map((t) => (t.kind === 'document' ? t.bufferKey : ''))
    ).toEqual(['c:/wiki/main.md'])
    expect(splitSnap.panes.secondary.tabs.map((t) => t.id)).toEqual([splitTab.id])
    if (splitTab.kind !== 'document') throw new Error('expected document tab')
    expect(splitTab.mode).toBe('wysiwyg')
    expect(splitTab.scrollTop).toBe(155)
  })

  it('closeUnstagedDiffTabsForPaths closes matching unstaged diff tabs across both panes while preserving staged, commit, and other unstaged diff tabs', () => {
    const store = new PaneTabStore()
    const docTab = store.openTab('c:/wiki/docs/a.md')

    // Primary: doc + unstaged(docs/a.md)
    const primaryUnstagedA = store.openDiffTab({
      kind: 'unstaged',
      path: 'docs/a.md',
      status: 'M'
    })
    // Secondary: staged(docs/a.md), commit(docs/a.md), unstaged(docs/b.md), and duplicate unstaged(docs/a.md)
    const secondaryStagedA = store.openDiffTab(
      { kind: 'staged', path: 'docs/a.md', status: 'M' },
      { paneId: 'secondary' }
    )
    store.duplicateTabToOtherPane('primary', primaryUnstagedA.id)
    expect(store.getSnapshot().splitMode).toBe('horizontal')
    expect(store.getSnapshot().panes.secondary.tabs).toHaveLength(2)

    store.closeUnstagedDiffTabsForPaths(['docs/a.md'])

    const afterFirst = store.getSnapshot()
    expect(afterFirst.panes.primary.tabs.map((t) => t.id)).toEqual([docTab.id])
    expect(afterFirst.panes.secondary.tabs.map((t) => t.id)).toEqual([secondaryStagedA.id])
    expect(afterFirst.splitMode).toBe('horizontal')

    // Closing the sole secondary unstaged diff tab collapses split mode back to single while keeping commit diff in primary
    const commitTab = store.openDiffTab(
      {
        kind: 'commit',
        commitHash: '1234567890abcdef',
        shortHash: '1234567',
        path: 'docs/b.md',
        status: 'M'
      },
      { paneId: 'primary' }
    )
    store.closeTab('secondary', secondaryStagedA.id)
    store.openDiffTab({ kind: 'unstaged', path: 'docs/b.md', status: '?' }, { paneId: 'secondary' })
    expect(store.getSnapshot().splitMode).toBe('horizontal')

    store.closeUnstagedDiffTabsForPaths(['docs/b.md'])

    const afterSecond = store.getSnapshot()
    expect(afterSecond.splitMode).toBe('single')
    expect(afterSecond.panes.secondary.tabs).toHaveLength(0)
    expect(afterSecond.panes.primary.tabs.map((t) => t.id)).toEqual([docTab.id, commitTab.id])
  })

  it('closeAllUnstagedDiffTabs closes all unstaged diff tabs across both panes while preserving staged, commit, and document tabs', () => {
    const store = new PaneTabStore()
    const docTab = store.openTab('c:/wiki/docs/a.md')
    const primaryUnstaged = store.openDiffTab({ kind: 'unstaged', path: 'docs/a.md', status: 'M' })
    const secondaryUnstaged = store.openDiffTab(
      { kind: 'unstaged', path: 'docs/b.md', status: '?' },
      { paneId: 'secondary' }
    )
    const stagedTab = store.openDiffTab(
      { kind: 'staged', path: 'docs/a.md', status: 'M' },
      { paneId: 'secondary' }
    )
    expect(store.getSnapshot().splitMode).toBe('horizontal')
    expect(primaryUnstaged.id).not.toBe(secondaryUnstaged.id)

    store.closeAllUnstagedDiffTabs()

    const afterFirst = store.getSnapshot()
    expect(afterFirst.panes.primary.tabs.map((t) => t.id)).toEqual([docTab.id])
    expect(afterFirst.panes.secondary.tabs.map((t) => t.id)).toEqual([stagedTab.id])
    expect(afterFirst.splitMode).toBe('horizontal')

    // Reopen an unstaged diff in secondary after closing stagedTab, and keep commit tab in primary
    store.closeTab('secondary', stagedTab.id)
    const commitTab = store.openDiffTab(
      {
        kind: 'commit',
        commitHash: '1234567890abcdef',
        shortHash: '1234567',
        path: 'docs/c.md',
        status: 'M'
      },
      { paneId: 'primary' }
    )
    store.openDiffTab({ kind: 'unstaged', path: 'docs/c.md', status: 'D' }, { paneId: 'secondary' })
    expect(store.getSnapshot().splitMode).toBe('horizontal')

    store.closeAllUnstagedDiffTabs()

    const afterSecond = store.getSnapshot()
    expect(afterSecond.splitMode).toBe('single')
    expect(afterSecond.panes.secondary.tabs).toHaveLength(0)
    expect(afterSecond.panes.primary.tabs.map((t) => t.id)).toEqual([docTab.id, commitTab.id])
  })

  it('restores layout while preserving config tabs', () => {
    const store = new PaneTabStore()
    store.openTab('c:/wiki/alpha/a.md', { mode: 'wysiwyg' })
    const bTab = store.openTab('c:/wiki/alpha/b.md', { paneId: 'secondary', mode: 'split' })
    store.openDiffTab({ kind: 'unstaged', path: 'a.md', status: 'M' }, { paneId: 'secondary' })
    store.openTab('c:/users/test/config.json', { paneId: 'primary' })
    store.openTab('c:/outside/secret.md', { paneId: 'secondary' })

    // Simulate workspace switch keeping only config.json open, then restoring workspace beta layout
    store.closeTabsByBufferKeys(['c:/wiki/alpha/a.md', 'c:/wiki/alpha/b.md', 'c:/outside/secret.md'])
    store.closeAllDiffTabs()
    expect(store.getBufferKeys()).toEqual(['c:/users/test/config.json'])

    store.restoreWorkspaceLayout(
      {
        splitMode: 'horizontal',
        splitRatio: 0.4,
        activePaneId: 'secondary',
        panes: {
          primary: {
            tabs: [
              {
                bufferKey: 'c:/wiki/beta/one.md',
                mode: 'preview',
                cursor: { selectionStart: 0, selectionEnd: 0 },
                scrollTop: 80,
                splitPreviewRatio: 0.5
              }
            ],
            activeTabKey: 'c:/wiki/beta/one.md'
          },
          secondary: {
            tabs: [
              {
                bufferKey: 'c:/wiki/beta/two.md',
                mode: 'raw',
                cursor: { selectionStart: 4, selectionEnd: 9 },
                scrollTop: 220,
                splitPreviewRatio: 0.5
              }
            ],
            activeTabKey: 'c:/wiki/beta/two.md'
          }
        }
      },
      {
        preserveTab: (tab) =>
          tab.kind === 'document' && tab.bufferKey === 'c:/users/test/config.json'
      }
    )

    const restored = store.getSnapshot()
    expect(restored.splitMode).toBe('horizontal')
    expect(restored.splitRatio).toBe(0.4)
    expect(restored.activePaneId).toBe('secondary')
    expect(
      restored.panes.primary.tabs.map((t) => (t.kind === 'document' ? t.bufferKey : ''))
    ).toEqual(['c:/wiki/beta/one.md', 'c:/users/test/config.json'])
    expect(restored.panes.primary.activeTabId).toBe(restored.panes.primary.tabs[0].id)
    expect(
      restored.panes.secondary.tabs.map((t) => (t.kind === 'document' ? t.bufferKey : ''))
    ).toEqual(['c:/wiki/beta/two.md'])
    expect(restored.panes.secondary.activeTabId).toBe(restored.panes.secondary.tabs[0].id)
    expect(restored.panes.secondary.tabs[0]).toMatchObject({
      mode: 'raw',
      cursor: { selectionStart: 4, selectionEnd: 9 },
      scrollTop: 220
    })
    expect(bTab.id).not.toBe(restored.panes.secondary.tabs[0].id)
  })

  it('stores per-tab in-memory mermaidHeights by occurrence index across mode, split, move, and rename while deleting cleared keys', () => {
    const transitions: PaneTabTransition[] = []
    const store = new PaneTabStore({
      onTransition: (transition) => transitions.push(transition)
    })

    const docTabA = store.openTab('c:/wiki/a.md', { mode: 'wysiwyg' })
    const docTabB = store.openTab('c:/wiki/b.md', { mode: 'preview' })
    expect(docTabA.mermaidHeights).toBeUndefined()

    const transitionCountBefore = transitions.length

    // Set heights for two Mermaid blocks in tab A and one in tab B
    store.updateTabViewState('primary', docTabA.id, {
      mermaidHeights: { '0': 280, '1': 420 }
    })
    store.updateTabViewState('primary', docTabB.id, {
      mermaidHeights: { '0': 190, '1': 0.2, '2': -10, '3': Number.NaN }
    })

    // No spurious mode/tab transition emitted for height updates
    expect(transitions).toHaveLength(transitionCountBefore)

    const getDocTab = (paneId: 'primary' | 'secondary', tabId: string) => {
      const tab = store.getTab(paneId, tabId)
      if (tab?.kind !== 'document') {
        throw new Error(`Expected document tab ${tabId}`)
      }
      return tab
    }

    expect(getDocTab('primary', docTabA.id).mermaidHeights).toEqual({ '0': 280, '1': 420 })
    expect(getDocTab('primary', docTabB.id).mermaidHeights).toEqual({ '0': 190 })

    // Mode switching, split move, rename, and collapse preserve mermaidHeights per tab
    store.updateTabViewState('primary', docTabA.id, { mode: 'preview' })
    store.updateTabViewState('primary', docTabA.id, { mode: 'split' })
    store.splitWithTab('primary', docTabA.id, 'horizontal')
    store.remapBufferKeys([{ oldKey: 'c:/wiki/a.md', newKey: 'c:/wiki/a-renamed.md' }])
    expect(getDocTab('secondary', docTabA.id).mermaidHeights).toEqual({ '0': 280, '1': 420 })

    store.setSplitMode('single')
    expect(getDocTab('primary', docTabA.id).mermaidHeights).toEqual({ '0': 280, '1': 420 })
    expect(getDocTab('primary', docTabB.id).mermaidHeights).toEqual({ '0': 190 })

    // Removing one key preserves remaining key; removing all keys clears mermaidHeights
    store.updateTabViewState('primary', docTabA.id, {
      mermaidHeights: { '1': 420 }
    })
    expect(getDocTab('primary', docTabA.id).mermaidHeights).toEqual({ '1': 420 })

    store.updateTabViewState('primary', docTabA.id, {
      mermaidHeights: {}
    })
    expect(getDocTab('primary', docTabA.id).mermaidHeights).toBeUndefined()
    expect(getDocTab('primary', docTabB.id).mermaidHeights).toEqual({ '0': 190 })
  })

  it('closeStagedDiffTabsExcept closes only staged diff tabs outside the active set across both panes', () => {
    const store = new PaneTabStore()
    const docTab = store.openTab('c:/wiki/docs/keep.md')
    const keepStagedTab = store.openDiffTab({ kind: 'staged', path: 'docs/keep.md', status: 'M' })
    store.openDiffTab({ kind: 'staged', path: 'docs/stashed.md', status: 'A' }, { paneId: 'secondary' })
    expect(store.getSnapshot().splitMode).toBe('horizontal')

    store.closeStagedDiffTabsExcept(new Set(['docs/keep.md']))

    const afterFirst = store.getSnapshot()
    expect(afterFirst.splitMode).toBe('single')
    expect(afterFirst.panes.secondary.tabs).toHaveLength(0)
    expect(afterFirst.panes.primary.tabs.map((t) => t.id)).toEqual([docTab.id, keepStagedTab.id])

    // Primary stale staged diff tab is closed while secondary unstaged diff tab is preserved
    store.openDiffTab({ kind: 'staged', path: 'docs/stashed.md', status: 'A' }, { paneId: 'primary' })
    const secondaryUnstaged = store.openDiffTab(
      { kind: 'unstaged', path: 'docs/stashed.md', status: 'M' },
      { paneId: 'secondary' }
    )
    store.closeStagedDiffTabsExcept(new Set(['docs/keep.md']))

    const afterSecond = store.getSnapshot()
    expect(afterSecond.panes.primary.tabs.map((t) => t.id)).toEqual([docTab.id])
    expect(afterSecond.panes.secondary.tabs.map((t) => t.id)).toEqual([secondaryUnstaged.id])
  })

  it('reconcileStashDiffTabs closes removed stashHash diff tabs across both panes, collapses empty split panes, and updates renumbered stashRefs', () => {
    const store = new PaneTabStore()
    const docTab = store.openTab('c:/wiki/docs/keep.md')
    const hashA = '1111111111111111111111111111111111111111'
    const hashB = '2222222222222222222222222222222222222222'

    // Primary has doc + stashA; Secondary has stashB (sole tab in secondary)
    store.openDiffTab({
      kind: 'stash',
      stashRef: 'stash@{0}',
      stashHash: hashA,
      path: 'draft-a.md',
      status: '?'
    })
    store.openDiffTab(
      {
        kind: 'stash',
        stashRef: 'stash@{1}',
        stashHash: hashB,
        path: 'notes-b.md',
        status: 'M'
      },
      { paneId: 'secondary' }
    )
    expect(store.getSnapshot().splitMode).toBe('horizontal')

    // Remove hashA (dropped stash@{0}): stashB remains and renumbers from stash@{1} to stash@{0}
    store.reconcileStashDiffTabs([
      {
        ref: 'stash@{0}',
        hash: hashB,
        branch: 'main',
        message: 'stash b',
        createdAt: '2026-11-20T10:00:00Z'
      }
    ])
    const afterDropA = store.getSnapshot()
    expect(afterDropA.panes.primary.tabs.map((t) => t.id)).toEqual([docTab.id])
    expect(afterDropA.panes.primary.activeTabId).toBe(docTab.id)
    expect(afterDropA.splitMode).toBe('horizontal')
    expect(afterDropA.panes.secondary.tabs[0]).toMatchObject({
      kind: 'diff',
      diff: {
        request: {
          kind: 'stash',
          stashRef: 'stash@{0}',
          stashHash: hashB,
          path: 'notes-b.md',
          status: 'M'
        }
      }
    })

    // Remove hashB (sole tab in secondary) -> closes tab and collapses split mode back to single
    store.reconcileStashDiffTabs([])
    const afterClear = store.getSnapshot()
    expect(afterClear.splitMode).toBe('single')
    expect(afterClear.activePaneId).toBe('primary')
    expect(afterClear.panes.secondary.tabs).toHaveLength(0)
    expect(afterClear.panes.primary.tabs.map((t) => t.id)).toEqual([docTab.id])

    // Commit / unstaged / staged diff tabs stay preserved when stash list empties
    const commitTab = store.openDiffTab(
      {
        kind: 'commit',
        commitHash: 'abcdef1234567890',
        shortHash: 'abcdef1',
        path: 'commit.md',
        status: 'M'
      },
      { paneId: 'secondary' }
    )
    store.reconcileStashDiffTabs([])
    expect(store.getSnapshot().splitMode).toBe('horizontal')
    expect(store.getSnapshot().panes.secondary.tabs.map((t) => t.id)).toEqual([commitTab.id])
  })

  it('supports VS Code-style preview and pinned diff tabs with max 1 preview per pane', () => {
    const store = new PaneTabStore()

    // 1. Single click opens a preview diff tab (isPreview: true)
    const previewA = store.openDiffTab({ kind: 'unstaged', path: 'docs/a.md', status: 'M' })
    expect(previewA.diff.isPreview).toBe(true)

    // 2. Single click on another file replaces the existing preview tab
    const previewB = store.openDiffTab({ kind: 'unstaged', path: 'docs/b.md', status: 'M' })
    expect(previewB.id).toBe(previewA.id)
    expect(previewB.diff.isPreview).toBe(true)
    expect(store.getSnapshot().panes.primary.tabs).toHaveLength(1)

    // 3. Pinned open on a new file adds a second tab without touching existing preview tab
    const pinnedC = store.openDiffTab(
      { kind: 'unstaged', path: 'docs/c.md', status: 'M' },
      { pinned: true }
    )
    expect(pinnedC.id).not.toBe(previewB.id)
    expect(pinnedC.diff.isPreview).toBe(false)
    expect(store.getSnapshot().panes.primary.tabs).toHaveLength(2)
    expect(store.getSnapshot().panes.primary.activeTabId).toBe(pinnedC.id)

    // 4. Single click on already-open pinned tab focuses it without demoting to preview
    const focusedC = store.openDiffTab({ kind: 'unstaged', path: 'docs/c.md', status: 'M' })
    expect(focusedC.id).toBe(pinnedC.id)
    expect(focusedC.diff.isPreview).toBe(false)

    // 5. Pinned open on already-open preview tab promotes it to pinned without duplicating
    const promotedB = store.openDiffTab(
      { kind: 'unstaged', path: 'docs/b.md', status: 'M' },
      { pinned: true }
    )
    expect(promotedB.id).toBe(previewB.id)
    expect(promotedB.diff.isPreview).toBe(false)
    expect(store.getSnapshot().panes.primary.tabs).toHaveLength(2)

    // 6. Opening a new preview tab now creates a new tab (since no preview exists)
    const previewD = store.openDiffTab({ kind: 'unstaged', path: 'docs/d.md', status: 'M' })
    expect(previewD.diff.isPreview).toBe(true)
    expect(store.getSnapshot().panes.primary.tabs).toHaveLength(3)

    // 7. pinTab promotes previewD to pinned
    store.pinTab('primary', previewD.id)
    const afterPin = store
      .getSnapshot()
      .panes.primary.tabs.find((tab) => tab.id === previewD.id)
    expect(afterPin?.kind === 'diff' && afterPin.diff.isPreview).toBe(false)
  })

  it('maintains max-1-preview invariant across duplicate, transfer, move, split merge, and preserves isPreview on branch-compare reconcile', () => {
    const store = new PaneTabStore()

    // Primary has preview A; duplicate to secondary -> secondary copy is pinned
    const primaryPreview = store.openDiffTab({
      kind: 'branch-compare',
      baseRef: 'main',
      compareRef: 'feat',
      mode: 'three-dot',
      path: 'a.md',
      status: 'M'
    })
    const dupSecondary = store.duplicateTabToOtherPane('primary', primaryPreview.id)
    expect(dupSecondary?.kind === 'diff' && dupSecondary.diff.isPreview).toBe(false)

    // Secondary opens its own preview B, then moves it to primary (which already has preview A) -> moved tab becomes pinned
    store.focusPane('secondary')
    const secondaryPreview = store.openDiffTab({
      kind: 'branch-compare',
      baseRef: 'main',
      compareRef: 'feat',
      mode: 'three-dot',
      path: 'b.md',
      status: 'M'
    })
    expect(secondaryPreview.diff.isPreview).toBe(true)
    store.moveTab('secondary', 'primary', secondaryPreview.id)
    const primaryAfterMove = store.getSnapshot().panes.primary.tabs.filter((t) => t.kind === 'diff')
    expect(primaryAfterMove.filter((t) => t.diff.isPreview === true)).toHaveLength(1)
    expect(primaryAfterMove.find((t) => t.id === secondaryPreview.id)?.diff.isPreview).toBe(false)

    // Secondary opens preview C, then setSplitMode('single') merges -> primary still has max 1 preview
    store.focusPane('secondary')
    const secondaryPreviewC = store.openDiffTab({
      kind: 'branch-compare',
      baseRef: 'main',
      compareRef: 'feat',
      mode: 'three-dot',
      path: 'c.md',
      status: 'M'
    })
    expect(secondaryPreviewC.diff.isPreview).toBe(true)
    store.setSplitMode('single')
    const mergedDiffs = store.getSnapshot().panes.primary.tabs.filter((t) => t.kind === 'diff')
    expect(mergedDiffs.filter((t) => t.diff.isPreview === true)).toHaveLength(1)
    expect(mergedDiffs.find((t) => t.id === primaryPreview.id)?.diff.isPreview).toBe(true)
    expect(mergedDiffs.find((t) => t.id === secondaryPreviewC.id)?.diff.isPreview).toBe(false)

    // acceptTransferredTab opens diff tab as pinned
    const transferred = store.acceptTransferredTab({
      kind: 'diff',
      diff: {
        request: { kind: 'unstaged', path: 'x.md', status: 'M' },
        viewMode: 'side-by-side'
      }
    })
    expect(transferred.kind === 'diff' && transferred.diff.isPreview).toBe(false)

    // reconcileBranchCompareDiffTabs updates all branch-compare tabs, closes out-of-range, and preserves isPreview
    store.reconcileBranchCompareDiffTabs({
      baseRef: 'main',
      compareRef: 'feat',
      mode: 'two-dot',
      files: [
        { path: 'a.md', status: 'M' },
        { path: 'b.md', status: 'A' }
      ]
    })
    const afterReconcile = store
      .getSnapshot()
      .panes.primary.tabs.filter(
        (t): t is DiffTabItem => t.kind === 'diff' && t.diff.request.kind === 'branch-compare'
      )
    expect(afterReconcile).toHaveLength(2)
    expect(afterReconcile.find((t) => t.id === primaryPreview.id)?.diff).toMatchObject({
      isPreview: true,
      request: { mode: 'two-dot', path: 'a.md', status: 'M' }
    })
    expect(afterReconcile.find((t) => t.id === secondaryPreview.id)?.diff).toMatchObject({
      isPreview: false,
      request: { mode: 'two-dot', path: 'b.md', status: 'A' }
    })
  })

  it('supports snapshot tabs with preview+pin lifecycle, stash reconciliation, transfer, and workspace cleanup', () => {
    const store = new PaneTabStore()
    const docTab = store.openTab('c:/wiki/docs/keep.md')

    // 1. Single open creates preview snapshot tab
    const snapA = store.openSnapshotTab({
      path: 'src/a.ts',
      scope: { kind: 'git-ref', ref: 'abcdef1', displayRef: 'abcdef1' }
    })
    expect(snapA.kind).toBe('snapshot')
    expect(snapA.snapshot.isPreview).toBe(true)
    expect(snapA.snapshot.scrollTop).toBe(0)

    // 2. Second single open replaces preview snapshot tab in same pane
    const snapB = store.openSnapshotTab({
      path: 'src/b.ts',
      scope: { kind: 'git-index', displayRef: 'Staged' }
    })
    expect(snapB.id).toBe(snapA.id)
    expect(snapB.snapshot.request.path).toBe('src/b.ts')
    expect(snapB.snapshot.isPreview).toBe(true)

    // 3. Pinned open adds a separate tab and promotes when re-opened pinned
    const snapPinnedC = store.openSnapshotTab(
      {
        path: 'src/c.ts',
        scope: { kind: 'git-ref', ref: 'main', displayRef: 'main' }
      },
      { pinned: true }
    )
    expect(snapPinnedC.id).not.toBe(snapB.id)
    expect(snapPinnedC.snapshot.isPreview).toBe(false)

    // 4. pinTab promotes preview tab
    store.pinTab('primary', snapB.id)
    const promotedB = store
      .getSnapshot()
      .panes.primary.tabs.find((t) => t.id === snapB.id)
    expect(promotedB?.kind === 'snapshot' && promotedB.snapshot.isPreview).toBe(false)

    // 5. Stash snapshot tabs are pruned when stashHash disappears
    const stashHash = '1111111111111111111111111111111111111111'
    const stashSnap = store.openSnapshotTab(
      {
        path: 'src/stash.ts',
        scope: { kind: 'git-ref', ref: stashHash, displayRef: 'stash@{0}' },
        stashHash
      },
      { paneId: 'secondary' }
    )
    expect(store.getSnapshot().splitMode).toBe('horizontal')
    store.reconcileStashDiffTabs([])
    expect(store.getSnapshot().splitMode).toBe('single')
    expect(
      store.getSnapshot().panes.secondary.tabs.some((t) => t.id === stashSnap.id)
    ).toBe(false)

    // 6. acceptTransferredTab opens snapshot tab as pinned
    const transferred = store.acceptTransferredTab({
      kind: 'snapshot',
      snapshot: {
        request: {
          path: 'src/transferred.ts',
          scope: { kind: 'git-ref', ref: 'HEAD', displayRef: 'HEAD' }
        },
        scrollTop: 120
      }
    })
    expect(transferred.kind === 'snapshot' && transferred.snapshot.isPreview).toBe(false)
    expect(transferred.kind === 'snapshot' && transferred.snapshot.scrollTop).toBe(120)

    // 7. closeAllSnapshotTabs removes snapshot tabs while preserving document tabs
    store.closeAllSnapshotTabs()
    expect(store.getSnapshot().panes.primary.tabs.map((t) => t.id)).toEqual([docTab.id])
  })

  it('closes multiple tabs atomically via closeTabs, recalculates active tab, collapses/promotes split layout, returns lastReferenceBufferKeys, and emits tab-closed events', () => {
    const transitions: PaneTabTransition[] = []
    const store = new PaneTabStore({
      onTransition: (transition) => transitions.push(transition)
    })

    const a = store.openTab('c:/wiki/a.md')
    const b = store.openTab('c:/wiki/b.md')
    const c = store.openTab('c:/wiki/c.md')
    const d = store.openTab('c:/wiki/d.md')
    // Activate b, then close [a, b, d] -> c should become active
    store.activateTab('primary', b.id)

    // Also open a.md in secondary so a.md is NOT a last-reference buffer when closed in primary
    store.openTab('c:/wiki/a.md', { paneId: 'secondary' })
    store.focusPane('primary')

    const snapshotNotifications: number[] = []
    const unsubscribe = store.subscribe(() => {
      snapshotNotifications.push(1)
    })

    transitions.length = 0
    const result = store.closeTabs('primary', [a.id, b.id, d.id, 'non-existent-id'])
    unsubscribe()

    expect(snapshotNotifications).toHaveLength(1)
    expect(result.closedTabs.map((t) => t.id)).toEqual([a.id, b.id, d.id])
    expect(result.lastReferenceBufferKeys).toEqual([b.bufferKey, d.bufferKey])

    let snap = store.getSnapshot()
    expect(snap.panes.primary.tabs.map((t) => t.id)).toEqual([c.id])
    expect(snap.panes.primary.activeTabId).toBe(c.id)
    expect(snap.splitMode).toBe('horizontal')

    expect(transitions).toEqual([
      { type: 'tab-closed', paneId: 'primary', closedTab: a, isLastReferenceForBuffer: false },
      { type: 'tab-closed', paneId: 'primary', closedTab: b, isLastReferenceForBuffer: true },
      { type: 'tab-closed', paneId: 'primary', closedTab: d, isLastReferenceForBuffer: true }
    ])

    // Closing all tabs in primary promotes secondary to primary and collapses split mode
    transitions.length = 0
    const promoteResult = store.closeTabs('primary', [c.id])
    expect(promoteResult.closedTabs.map((t) => t.id)).toEqual([c.id])
    expect(promoteResult.lastReferenceBufferKeys).toEqual([c.bufferKey])

    snap = store.getSnapshot()
    expect(snap.splitMode).toBe('single')
    expect(snap.activePaneId).toBe('primary')
    expect(snap.panes.primary.tabs.map((t) => (t.kind === 'document' ? t.bufferKey : t.id))).toEqual([
      a.bufferKey
    ])
    expect(snap.panes.secondary.tabs).toHaveLength(0)

    // Splitting again and closing all tabs in secondary collapses split mode back to single
    const e = store.openTab('c:/wiki/e.md', { paneId: 'secondary' })
    expect(store.getSnapshot().splitMode).toBe('horizontal')
    const secondaryClose = store.closeTabs('secondary', [e.id])
    expect(secondaryClose.lastReferenceBufferKeys).toEqual([e.bufferKey])
    snap = store.getSnapshot()
    expect(snap.splitMode).toBe('single')
    expect(snap.activePaneId).toBe('primary')
    expect(snap.panes.secondary.tabs).toHaveLength(0)
  })

  it('remembers last markdown diff viewMode in session, blocks rendered on non-markdown, and preserves viewMode on transfer/duplicate', () => {
    const store = new PaneTabStore()

    // Default is side-by-side
    const md1 = store.openDiffTab({ kind: 'unstaged', path: 'docs/a.md', status: 'M' })
    expect(md1.diff.viewMode).toBe('side-by-side')

    // Switch markdown diff tab to rendered -> remembered for subsequent markdown diff tabs
    store.updateDiffTabViewMode('primary', md1.id, 'rendered')
    expect(store.getTab('primary', md1.id)).toMatchObject({
      kind: 'diff',
      diff: { viewMode: 'rendered' }
    })

    const md2 = store.openDiffTab({ kind: 'staged', path: 'docs/b.markdown', status: 'A' })
    expect(md2.diff.viewMode).toBe('rendered')

    // Non-markdown diff tab falls back to side-by-side even when session mode is rendered or explicitly passed
    const ts1 = store.openDiffTab({ kind: 'unstaged', path: 'src/app.ts', status: 'M' })
    expect(ts1.diff.viewMode).toBe('side-by-side')

    const tsExplicit = store.openDiffTab(
      { kind: 'unstaged', path: 'src/util.ts', status: 'M' },
      { viewMode: 'rendered', pinned: true }
    )
    expect(tsExplicit.diff.viewMode).toBe('side-by-side')

    store.updateDiffTabViewMode('primary', tsExplicit.id, 'rendered')
    expect(store.getTab('primary', tsExplicit.id)).toMatchObject({
      kind: 'diff',
      diff: { viewMode: 'side-by-side' }
    })

    // Duplicate & acceptTransferredTab preserve 'rendered' for markdown
    const mdPinned = store.openDiffTab(
      { kind: 'unstaged', path: 'docs/c.md', status: 'M' },
      { pinned: true }
    )
    expect(mdPinned.diff.viewMode).toBe('rendered')
    const dup = store.duplicateTabToOtherPane('primary', mdPinned.id)
    expect(dup?.kind === 'diff' && dup.diff.viewMode).toBe('rendered')

    const transferred = store.acceptTransferredTab({
      kind: 'diff',
      diff: {
        request: { kind: 'unstaged', path: 'docs/d.md', status: 'M' },
        viewMode: 'rendered'
      }
    })
    expect(transferred.kind === 'diff' && transferred.diff.viewMode).toBe('rendered')
  })
})
