import { describe, expect, it, vi } from 'vitest'
import { DocumentBufferStore } from '@shared/documentBufferStore'
import { DEFAULT_SEARCH_MATCH_OPTIONS } from '@shared/search'
import type { MarkdownHeading } from '../editor/MarkdownTocEngine'
import { PaneTabStore, type PaneId } from './PaneTabStore'
import { formatGitDiffTabKey } from '../utils/gitFilePresentation'
import {
  PaneNavigationCoordinator,
  resolveDocumentJumpHighlights
} from './PaneNavigationCoordinator'
import type { OpenedWorkspaceDocument } from './RendererBufferSyncClient'

const DETAILS_HEADING: MarkdownHeading = {
  level: 2,
  depth: 1,
  number: '1.1.',
  rawTitle: 'Details',
  title: 'Details',
  slug: 'details',
  line: 3,
  hasExplicitNumber: false
}

function setupNavigation() {
  const bufferStore = new DocumentBufferStore()
  const tabStore = new PaneTabStore()

  const openDocument = (filePath: string, content: string, paneId?: PaneId): OpenedWorkspaceDocument => {
    const name = filePath.split('/').pop() ?? filePath
    const buffer = bufferStore.openBuffer({
      kind: 'workspace',
      path: filePath,
      name,
      content
    })
    const tab = tabStore.openTab(buffer.key, {
      paneId,
      mode: 'raw'
    })
    return { paneId: paneId ?? tabStore.getSnapshot().activePaneId, tab, buffer }
  }

  const coordinator = new PaneNavigationCoordinator({
    tabStore,
    bufferStore,
    openWorkspaceFile: async (target, targetPaneId, _explicitName, isCancelled) => {
      if (isCancelled?.()) return null
      const filePath = typeof target === 'string' ? target : target.path
      const existing = bufferStore.getBuffer(filePath)
      const content = existing?.content ?? '# Title\nAlpha line\n## Section'
      return openDocument(filePath, content, targetPaneId)
    }
  })

  return { bufferStore, tabStore, coordinator, openDocument }
}

describe('PaneNavigationCoordinator', () => {
  it('auto-invalidates pending Search Panel jump on tab-opened, tab-switched, editor-mode-changed, tab-closed, buffer edit, and workspace switch', async () => {
    const { bufferStore, tabStore, coordinator, openDocument } = setupNavigation()
    openDocument('C:/wiki/other.md', '# Other')

    await coordinator.openSearchLineMatch(
      { path: 'C:/wiki/alpha.md', name: 'alpha.md' },
      { lineNumber: 2, lineOffset: 0, lineText: 'Alpha line', matches: [{ start: 0, end: 5 }] },
      'Alpha',
      DEFAULT_SEARCH_MATCH_OPTIONS
    )

    const initialJump = coordinator.getSnapshot().jumpTargetByPane.primary
    expect(initialJump?.kind).toBe('document-search')
    if (initialJump?.kind === 'document-search') {
      expect(initialJump.request.query).toBe('Alpha')
      expect(initialJump.request.lineNumber).toBe(2)
    }

    // 1. Buffer content edit invalidates jump
    const alphaBuf = bufferStore.getBuffer('C:/wiki/alpha.md')!
    bufferStore.updateContent(alphaBuf.key, '# Title\nEdited Alpha line')
    expect(coordinator.getSnapshot().jumpTargetByPane.primary).toBeNull()

    // 2. Re-dispatch, then editor-mode-changed invalidates jump
    await coordinator.openSearchLineMatch(
      { path: 'C:/wiki/alpha.md', name: 'alpha.md' },
      { lineNumber: 2, lineOffset: 0, lineText: 'Edited Alpha line', matches: [{ start: 7, end: 12 }] },
      'Alpha',
      DEFAULT_SEARCH_MATCH_OPTIONS
    )
    const activeTab = tabStore.getActiveTab('primary')!
    expect(coordinator.getSnapshot().jumpTargetByPane.primary?.kind).toBe('document-search')
    tabStore.updateTabViewState('primary', activeTab.id, { mode: 'preview' })
    expect(coordinator.getSnapshot().jumpTargetByPane.primary).toBeNull()

    // 3. Re-dispatch, then tab-switched invalidates jump
    await coordinator.openSearchLineMatch(
      { path: 'C:/wiki/alpha.md', name: 'alpha.md' },
      { lineNumber: 2, lineOffset: 0, lineText: 'Edited Alpha line', matches: [{ start: 7, end: 12 }] },
      'Alpha',
      DEFAULT_SEARCH_MATCH_OPTIONS
    )
    expect(coordinator.getSnapshot().jumpTargetByPane.primary?.kind).toBe('document-search')
    const otherTab = tabStore.getSnapshot().panes.primary.tabs[0]
    tabStore.activateTab('primary', otherTab.id)
    expect(coordinator.getSnapshot().jumpTargetByPane.primary).toBeNull()

    // 4. Re-dispatch, then tab-opened invalidates jump
    await coordinator.openSearchLineMatch(
      { path: 'C:/wiki/alpha.md', name: 'alpha.md' },
      { lineNumber: 2, lineOffset: 0, lineText: 'Edited Alpha line', matches: [{ start: 7, end: 12 }] },
      'Alpha',
      DEFAULT_SEARCH_MATCH_OPTIONS
    )
    expect(coordinator.getSnapshot().jumpTargetByPane.primary?.kind).toBe('document-search')
    openDocument('C:/wiki/third.md', '# Third')
    expect(coordinator.getSnapshot().jumpTargetByPane.primary).toBeNull()

    // 5. Re-dispatch, then tab-closed invalidates jump
    await coordinator.openSearchLineMatch(
      { path: 'C:/wiki/alpha.md', name: 'alpha.md' },
      { lineNumber: 2, lineOffset: 0, lineText: 'Edited Alpha line', matches: [{ start: 7, end: 12 }] },
      'Alpha',
      DEFAULT_SEARCH_MATCH_OPTIONS
    )
    const alphaTab = tabStore.getActiveTab('primary')!
    expect(coordinator.getSnapshot().jumpTargetByPane.primary?.kind).toBe('document-search')
    tabStore.closeTab('primary', alphaTab.id)
    expect(coordinator.getSnapshot().jumpTargetByPane.primary).toBeNull()

    // 6. Re-dispatch, then resetForWorkspaceSwitch invalidates jump
    await coordinator.openSearchLineMatch(
      { path: 'C:/wiki/alpha.md', name: 'alpha.md' },
      { lineNumber: 2, lineOffset: 0, lineText: 'Edited Alpha line', matches: [{ start: 7, end: 12 }] },
      'Alpha',
      DEFAULT_SEARCH_MATCH_OPTIONS
    )
    expect(coordinator.getSnapshot().jumpTargetByPane.primary?.kind).toBe('document-search')
    coordinator.resetForWorkspaceSwitch()
    expect(coordinator.getSnapshot().jumpTargetByPane.primary).toBeNull()

    coordinator.dispose()
  })

  it('cancels stale in-flight async search jump when superseded by a newer jump or another tab open', async () => {
    let resolveSlow!: (val: OpenedWorkspaceDocument | null) => void
    const slowPromise = new Promise<OpenedWorkspaceDocument | null>((resolve) => {
      resolveSlow = resolve
    })

    const bufferStore = new DocumentBufferStore()
    const tabStore = new PaneTabStore()
    const slowOpenCancelled = vi.fn()

    const coordinator = new PaneNavigationCoordinator({
      tabStore,
      bufferStore,
      openWorkspaceFile: async (target, _paneId, _name, isCancelled) => {
        const filePath = typeof target === 'string' ? target : target.path
        if (filePath.includes('slow')) {
          const result = await slowPromise
          if (isCancelled?.()) {
            slowOpenCancelled()
            return null
          }
          return result
        }
        const buffer = bufferStore.openBuffer({
          kind: 'workspace',
          path: filePath,
          name: 'fast.md',
          content: '# Fast\nFastTarget'
        })
        const tab = tabStore.openTab(buffer.key, { mode: 'raw' })
        return { paneId: tabStore.getSnapshot().activePaneId, tab, buffer }
      }
    })

    const slowDispatch = coordinator.openSearchLineMatch(
      { path: 'C:/wiki/slow.md', name: 'slow.md' },
      { lineNumber: 1, lineOffset: 0, lineText: 'SlowTarget', matches: [{ start: 0, end: 10 }] },
      'SlowTarget',
      DEFAULT_SEARCH_MATCH_OPTIONS
    )

    // Another tab opens while slow jump is in flight -> invalidates slow jump
    const otherBuf = bufferStore.openBuffer({
      kind: 'workspace',
      path: 'C:/wiki/other.md',
      name: 'other.md',
      content: '# Other'
    })
    tabStore.openTab(otherBuf.key, { mode: 'raw' })

    const slowBuf = bufferStore.openBuffer({
      kind: 'workspace',
      path: 'C:/wiki/slow.md',
      name: 'slow.md',
      content: '# Slow\nSlowTarget'
    })
    const slowTab = tabStore.openTab(slowBuf.key, {
      mode: 'raw'
    })
    resolveSlow({ paneId: tabStore.getSnapshot().activePaneId, tab: slowTab, buffer: slowBuf })
    await slowDispatch

    expect(slowOpenCancelled).toHaveBeenCalledTimes(1)
    expect(coordinator.getSnapshot().jumpTargetByPane.primary).toBeNull()

    coordinator.dispose()
  })

  it('manages Document Outline scroll request, pinned heading, scroll-spy updates, and auto-invalidates on tab/mode/edit/workspace transitions', () => {
    const { bufferStore, tabStore, coordinator, openDocument } = setupNavigation()
    const { paneId, tab } = openDocument('C:/wiki/guide.md', '# Intro\n\n## Details\nBody')
    const second = openDocument('C:/wiki/second.md', '# Second')
    tabStore.activateTab(paneId, tab.id)

    coordinator.selectOutlineHeading(DETAILS_HEADING, 1)

    let snap = coordinator.getSnapshot()
    expect(snap.jumpTargetByPane[paneId]).toEqual({
      kind: 'outline',
      paneId,
      tabId: tab.id,
      request: {
        paneId,
        tabId: tab.id,
        mode: 'raw',
        line: 3,
        slug: 'details',
        index: 1,
        nonce: 1
      }
    })
    expect(snap.activeHeadingIndex).toBe(1)

    // Programmatic scroll spy report does NOT drop pin
    coordinator.reportActiveHeading({
      context: { paneId, tabId: tab.id, mode: 'raw' },
      headingIndex: 0,
      isUserScroll: false
    })
    expect(coordinator.getSnapshot().activeHeadingIndex).toBe(1)

    // User scroll spy report DOES drop pin and updates activeHeadingIndex
    coordinator.reportActiveHeading({
      context: { paneId, tabId: tab.id, mode: 'raw' },
      headingIndex: 0,
      isUserScroll: true
    })
    expect(coordinator.getSnapshot().activeHeadingIndex).toBe(0)

    // Re-select heading, then buffer edit auto-invalidates outline jump target and pin
    coordinator.selectOutlineHeading(DETAILS_HEADING, 1)
    expect(coordinator.getSnapshot().jumpTargetByPane[paneId]?.kind).toBe('outline')
    bufferStore.updateContent(tab.bufferKey, '# Intro\n\n## Details\nEdited Body')
    snap = coordinator.getSnapshot()
    expect(snap.jumpTargetByPane[paneId]).toBeNull()
    expect(snap.activeHeadingIndex).toBe(0)

    // Re-select heading, then editor-mode-changed auto-invalidates outline jump target
    coordinator.selectOutlineHeading(DETAILS_HEADING, 1)
    expect(coordinator.getSnapshot().jumpTargetByPane[paneId]?.kind).toBe('outline')
    tabStore.updateTabViewState(paneId, tab.id, { mode: 'split' })
    expect(coordinator.getSnapshot().jumpTargetByPane[paneId]).toBeNull()

    // Re-select heading, then tab-switched auto-invalidates outline jump target
    coordinator.selectOutlineHeading(DETAILS_HEADING, 1)
    expect(coordinator.getSnapshot().jumpTargetByPane[paneId]?.kind).toBe('outline')
    tabStore.activateTab(paneId, second.tab.id)
    expect(coordinator.getSnapshot().jumpTargetByPane[paneId]).toBeNull()

    // Re-select heading, then resetForWorkspaceSwitch clears state
    tabStore.activateTab(paneId, tab.id)
    coordinator.selectOutlineHeading(DETAILS_HEADING, 1)
    expect(coordinator.getSnapshot().jumpTargetByPane[paneId]?.kind).toBe('outline')
    coordinator.resetForWorkspaceSwitch()
    snap = coordinator.getSnapshot()
    expect(snap.jumpTargetByPane[paneId]).toBeNull()
    expect(snap.activeHeadingIndex).toBeNull()

    coordinator.dispose()
  })

  it('derives mode-specific jump highlights with Split suppressing Preview scroll', () => {
    const request = {
      paneId: 'primary' as const,
      tabId: 'tab-1',
      query: 'alpha',
      options: { ...DEFAULT_SEARCH_MATCH_OPTIONS },
      lineNumber: 3,
      columnStart: 2,
      columnEnd: 7,
      nonce: 4
    }

    const splitHighlights = resolveDocumentJumpHighlights(request, 'tab-1', 'split', false)
    expect(splitHighlights.rawJumpHighlight).toEqual({
      lineNumber: 3,
      columnStart: 2,
      columnEnd: 7,
      nonce: 4
    })
    expect(splitHighlights.wysiwygJumpHighlight).toBeNull()
    expect(splitHighlights.previewJumpHighlight?.suppressScroll).toBe(true)

    const previewHighlights = resolveDocumentJumpHighlights(request, 'tab-1', 'preview', false)
    expect(previewHighlights.rawJumpHighlight).toBeNull()
    expect(previewHighlights.previewJumpHighlight?.suppressScroll).toBe(false)

    const imageHighlights = resolveDocumentJumpHighlights(request, 'tab-1', 'raw', true)
    expect(imageHighlights).toEqual({
      rawJumpHighlight: null,
      wysiwygJumpHighlight: null,
      previewJumpHighlight: null
    })
  })

  it('tracks per-pane navigation history (back/forward), caps stack at 50, restores closed tabs, and resets on workspace switch', async () => {
    const { coordinator, tabStore, openDocument } = setupNavigation()

    const first = openDocument('c:/wiki/a.ts', 'const a = 1\nconst b = 2\n')
    const second = openDocument('c:/wiki/b.ts', 'function b() {}\n')
    expect(coordinator.getSnapshot().historyByPane.primary).toEqual({
      canGoBack: false,
      canGoForward: false
    })

    // Record origin at a.ts line 2 before jumping to b.ts
    coordinator.recordNavigationOrigin('primary', {
      kind: 'document',
      tabId: first.tab.id,
      bufferKey: first.tab.bufferKey,
      filePath: 'c:/wiki/a.ts',
      lineNumber: 2,
      columnStart: 6,
      columnEnd: 7
    })
    expect(coordinator.getSnapshot().historyByPane.primary).toEqual({
      canGoBack: true,
      canGoForward: false
    })
    expect(coordinator.getSnapshot().historyByPane.secondary).toEqual({
      canGoBack: false,
      canGoForward: false
    })

    // Go back from b.ts line 1 -> restores a.ts line 2 and enables forward
    const wentBack = await coordinator.goBack('primary', {
      kind: 'document',
      tabId: second.tab.id,
      bufferKey: second.tab.bufferKey,
      filePath: 'c:/wiki/b.ts',
      lineNumber: 1,
      columnStart: 9,
      columnEnd: 10
    })
    expect(wentBack).toBe(true)
    expect(tabStore.getSnapshot().panes.primary.activeTabId).toBe(first.tab.id)
    const backTarget = coordinator.getSnapshot().jumpTargetByPane.primary
    expect(backTarget?.kind).toBe('document-search')
    if (backTarget?.kind === 'document-search') {
      expect(backTarget.request.lineNumber).toBe(2)
    }
    expect(coordinator.getSnapshot().historyByPane.primary).toEqual({
      canGoBack: false,
      canGoForward: true
    })

    // Close second tab, then goForward -> reopens b.ts and jumps to line 1
    tabStore.closeTab('primary', second.tab.id)
    const wentForward = await coordinator.goForward('primary')
    expect(wentForward).toBe(true)
    const forwardTarget = coordinator.getSnapshot().jumpTargetByPane.primary
    expect(forwardTarget?.kind).toBe('document-search')
    if (forwardTarget?.kind === 'document-search') {
      expect(forwardTarget.request.lineNumber).toBe(1)
    }
    expect(coordinator.getSnapshot().historyByPane.primary).toEqual({
      canGoBack: true,
      canGoForward: false
    })

    // Cap at 50 entries
    for (let i = 1; i <= 60; i += 1) {
      coordinator.recordNavigationOrigin('secondary', {
        kind: 'snapshot',
        tabId: `snap-${i}`,
        request: {
          path: 'src/x.ts',
          scope: { kind: 'git-ref', ref: 'HEAD', displayRef: 'HEAD' }
        },
        lineNumber: i,
        columnStart: 0,
        columnEnd: 1
      })
    }
    let backCount = 0
    while (await coordinator.goBack('secondary')) {
      backCount += 1
    }
    expect(backCount).toBe(50)

    // Preserves lineNumber and side on goBack -> goForward from Diff and Snapshot tabs
    const diffTab = tabStore.openDiffTab({ kind: 'unstaged', path: 'src/a.ts', status: 'M' }, { paneId: 'primary' })
    coordinator.jumpToDiffLine('primary', diffTab.id, 42, 'old')
    const snapTab = tabStore.openSnapshotTab(
      { path: 'src/b.ts', scope: { kind: 'git-ref', ref: 'HEAD', displayRef: 'HEAD' } },
      { paneId: 'primary' }
    )
    coordinator.recordNavigationOrigin('primary', {
      kind: 'diff',
      tabId: diffTab.id,
      request: diffTab.diff.request,
      viewMode: diffTab.diff.viewMode,
      lineNumber: 42,
      side: 'old'
    })
    coordinator.jumpToSnapshotLine('primary', snapTab.id, 17, 0, 5)
    expect(await coordinator.goBack('primary')).toBe(true)
    const diffBack = coordinator.getSnapshot().jumpTargetByPane.primary
    expect(diffBack?.kind).toBe('diff')
    if (diffBack?.kind === 'diff') {
      expect(diffBack.request.lineNumber).toBe(42)
      expect(diffBack.request.side).toBe('old')
    }
    expect(await coordinator.goForward('primary')).toBe(true)
    const snapForward = coordinator.getSnapshot().jumpTargetByPane.primary
    expect(snapForward?.kind).toBe('snapshot')
    if (snapForward?.kind === 'snapshot') {
      expect(snapForward.request.lineNumber).toBe(17)
    }

    // Workspace switch clears all history
    coordinator.resetForWorkspaceSwitch()
    expect(coordinator.getSnapshot().historyByPane.primary).toEqual({
      canGoBack: false,
      canGoForward: false
    })
    expect(coordinator.getSnapshot().historyByPane.secondary).toEqual({
      canGoBack: false,
      canGoForward: false
    })

    coordinator.dispose()
  })

  it('captures current pane entry uniformly across document, diff, and snapshot tabs', () => {
    const { coordinator, tabStore, openDocument } = setupNavigation()
    const doc = openDocument('C:/wiki/a.ts', 'line1\nline2\nline3')
    tabStore.updateTabViewState('primary', doc.tab.id, {
      cursor: { selectionStart: 8, selectionEnd: 8 }
    })

    expect(coordinator.captureCurrentPaneEntry('primary')).toEqual({
      kind: 'document',
      tabId: doc.tab.id,
      bufferKey: doc.tab.bufferKey,
      filePath: 'C:/wiki/a.ts',
      lineNumber: 2,
      columnStart: 2,
      columnEnd: 2
    })

    expect(
      coordinator.captureCurrentPaneEntry('primary', {
        tabId: doc.tab.id,
        lineNumber: 3,
        columnStart: 1,
        columnEnd: 4
      })
    ).toEqual({
      kind: 'document',
      tabId: doc.tab.id,
      bufferKey: doc.tab.bufferKey,
      filePath: 'C:/wiki/a.ts',
      lineNumber: 3,
      columnStart: 1,
      columnEnd: 4
    })

    const diffTab = tabStore.openDiffTab(
      { kind: 'commit', commitHash: 'abc1234', shortHash: 'abc1234', path: 'src/a.ts', status: 'M' },
      { paneId: 'primary', workspaceRootPath: 'C:/wiki' }
    )
    expect(
      coordinator.captureCurrentPaneEntry('primary', {
        tabId: diffTab.id,
        lineNumber: 12,
        side: 'old'
      })
    ).toEqual({
      kind: 'diff',
      tabId: diffTab.id,
      request: diffTab.diff.request,
      viewMode: diffTab.diff.viewMode,
      workspaceRootPath: 'C:/wiki',
      lineNumber: 12,
      side: 'old'
    })

    const snapTab = tabStore.openSnapshotTab(
      { path: 'src/b.ts', scope: { kind: 'git-ref', ref: 'abc1234', displayRef: 'abc1234' } },
      { paneId: 'primary', workspaceRootPath: 'C:/wiki' }
    )
    expect(
      coordinator.captureCurrentPaneEntry('primary', {
        tabId: snapTab.id,
        lineNumber: 7,
        columnStart: 2,
        columnEnd: 9
      })
    ).toEqual({
      kind: 'snapshot',
      tabId: snapTab.id,
      request: snapTab.snapshot.request,
      workspaceRootPath: 'C:/wiki',
      lineNumber: 7,
      columnStart: 2,
      columnEnd: 9
    })

    coordinator.dispose()
  })

  it('resolves symbol definitions, candidate popover, references fallback, context menu, and diff/snapshot scope', async () => {
    const bufferStore = new DocumentBufferStore()
    const tabStore = new PaneTabStore()
    const onRevealReferencesSection = vi.fn()

    const files = new Map<string, string>([
      ['C:/wiki/src/caller.ts', 'import { greet } from "./defs"\ngreet()\nunknownSym()\n'],
      ['C:/wiki/src/defs.ts', 'export function greet() {\n  return "hi"\n}\n'],
      ['C:/wiki/src/other.ts', 'greet()\nrefOnly()\n'],
      ['C:/wiki/src/dup1.ts', 'export function multi() {}\n'],
      ['C:/wiki/src/dup2.ts', 'export function multi() {}\n']
    ])

    const openDocument = (filePath: string, content: string, paneId?: PaneId): OpenedWorkspaceDocument => {
      const name = filePath.split('/').pop() ?? filePath
      const buffer = bufferStore.openBuffer({
        kind: 'workspace',
        path: filePath,
        name,
        content
      })
      const tab = tabStore.openTab(buffer.key, { paneId, mode: 'raw' })
      return { paneId: paneId ?? tabStore.getSnapshot().activePaneId, tab, buffer }
    }

    const coordinator = new PaneNavigationCoordinator({
      tabStore,
      bufferStore,
      openWorkspaceFile: async (target, targetPaneId, _name, isCancelled) => {
        if (isCancelled?.()) return null
        const filePath = typeof target === 'string' ? target : target.path
        const content = files.get(filePath) ?? ''
        return openDocument(filePath, content, targetPaneId)
      },
      searchSymbols: async ({ symbolName }) => {
        if (symbolName === 'greet') {
          return [
            {
              path: 'src/defs.ts',
              lineNumber: 1,
              columnStart: 16,
              columnEnd: 21,
              lineText: 'export function greet() {',
              kind: 'definition',
              symbolKind: 'function',
              symbolName: 'greet'
            },
            {
              path: 'src/other.ts',
              lineNumber: 1,
              columnStart: 0,
              columnEnd: 5,
              lineText: 'greet()',
              kind: 'reference',
              symbolKind: 'unknown',
              symbolName: 'greet'
            }
          ]
        }
        if (symbolName === 'multi') {
          return [
            {
              path: 'src/dup1.ts',
              lineNumber: 1,
              columnStart: 16,
              columnEnd: 21,
              lineText: 'export function multi() {}',
              kind: 'definition',
              symbolKind: 'function',
              symbolName: 'multi'
            },
            {
              path: 'src/dup2.ts',
              lineNumber: 1,
              columnStart: 16,
              columnEnd: 21,
              lineText: 'export function multi() {}',
              kind: 'definition',
              symbolKind: 'function',
              symbolName: 'multi'
            }
          ]
        }
        if (symbolName === 'refOnly') {
          return [
            {
              path: 'src/other.ts',
              lineNumber: 2,
              columnStart: 0,
              columnEnd: 7,
              lineText: 'refOnly()',
              kind: 'reference',
              symbolKind: 'unknown',
              symbolName: 'refOnly'
            }
          ]
        }
        return []
      },
      readWorkspaceFile: async (absPath) => files.get(absPath) ?? '',
      readGitBlobSnapshot: async (_root, req) => ({
        content: files.get(`C:/wiki/${req.path}`) ?? '',
        isBinary: false
      })
    })

    coordinator.setRuntimeContext({
      workspaceRootPath: 'C:/wiki',
      diffsByKey: {
        'commit:abc1234::src/caller.ts': {
          status: 'loaded',
          diff: {
            path: 'src/caller.ts',
            isBinary: false,
            rawPatch: '@@ -1,2 +1,3 @@\n import { greet } from "./defs"\n+greet()\n'
          } as never
        }
      },
      snapshotsByKey: {},
      openSnapshotTab: (request, options) => tabStore.openSnapshotTab(request, options),
      onRevealReferencesSection
    })

    const caller = openDocument('C:/wiki/src/caller.ts', files.get('C:/wiki/src/caller.ts')!)

    // 1. Single definition jump
    coordinator.handleSymbolNavigate('primary', caller.tab.id, {
      symbolName: 'greet',
      lineNumber: 2,
      columnStart: 0,
      columnEnd: 5,
      clientX: 100,
      clientY: 200,
      shiftKey: false
    })
    await vi.waitFor(() => {
      const target = coordinator.getSnapshot().jumpTargetByPane.primary
      expect(target?.kind).toBe('document-search')
      if (target?.kind === 'document-search') {
        expect(target.request.lineNumber).toBe(1)
      }
    })
    expect(tabStore.getActiveTab('primary')?.kind).toBe('document')
    expect(coordinator.getSnapshot().historyByPane.primary.canGoBack).toBe(true)

    // 2. Multiple definitions -> candidatePopover -> selectCandidate
    coordinator.handleSymbolNavigate('primary', caller.tab.id, {
      symbolName: 'multi',
      lineNumber: 2,
      columnStart: 0,
      columnEnd: 5,
      clientX: 120,
      clientY: 220,
      shiftKey: false
    })
    await vi.waitFor(() => {
      expect(coordinator.getSnapshot().candidatePopover?.candidates).toHaveLength(2)
    })
    const secondCandidate = coordinator.getSnapshot().candidatePopover!.candidates[1]
    coordinator.selectCandidate(secondCandidate)
    await vi.waitFor(() => {
      expect(coordinator.getSnapshot().candidatePopover).toBeNull()
    })

    // 3. Not found definition with other reference -> fallback to referencesState
    coordinator.handleSymbolNavigate('primary', caller.tab.id, {
      symbolName: 'refOnly',
      lineNumber: 3,
      columnStart: 0,
      columnEnd: 7,
      clientX: 50,
      clientY: 60,
      shiftKey: false
    })
    await vi.waitFor(() => {
      expect(coordinator.getSnapshot().referencesState.status).toBe('loaded')
    })
    expect(coordinator.getSnapshot().referencesState.fallbackNotice).toContain('참조')
    expect(onRevealReferencesSection).toHaveBeenCalled()

    // Clicking a reference match jumps and updates activeMatchKey while keeping list open
    const refMatch = coordinator.getSnapshot().referencesState.matches[0]
    coordinator.getSnapshot().referencesState.onSelectMatch?.(refMatch)
    await vi.waitFor(() => {
      expect(coordinator.getSnapshot().referencesState.activeMatchKey).toBeTruthy()
    })

    // 4. Not found definition and no other references -> notFoundTooltip
    coordinator.handleSymbolNavigate('primary', caller.tab.id, {
      symbolName: 'unknownSym',
      lineNumber: 3,
      columnStart: 0,
      columnEnd: 10,
      clientX: 10,
      clientY: 20,
      shiftKey: false
    })
    await vi.waitFor(() => {
      expect(coordinator.getSnapshot().notFoundTooltip?.symbolName).toBe('unknownSym')
    })
    coordinator.dismissTooltip()
    expect(coordinator.getSnapshot().notFoundTooltip).toBeNull()

    // 5. Context menu open, clamp, and execute
    coordinator.handleSymbolContextMenu('primary', caller.tab.id, {
      symbolName: 'greet',
      lineNumber: 2,
      columnStart: 0,
      columnEnd: 5,
      clientX: 300,
      clientY: 400,
      shiftKey: false
    })
    expect(coordinator.getSnapshot().contextMenu).toEqual({
      symbolName: 'greet',
      x: 300,
      y: 400
    })
    coordinator.clampContextMenuPosition(280, 380)
    expect(coordinator.getSnapshot().contextMenu?.x).toBe(280)
    coordinator.runContextMenuFindReferences()
    expect(coordinator.getSnapshot().contextMenu).toBeNull()
    await vi.waitFor(() => {
      expect(coordinator.getSnapshot().referencesState.symbolName).toBe('greet')
    })

    // 6. Commit Diff tab Ctrl+click outside hunk -> opens snapshot tab with commit scope
    const diffTab = tabStore.openDiffTab(
      { kind: 'commit', commitHash: 'abc1234', shortHash: 'abc1234', path: 'src/caller.ts', status: 'M' },
      { paneId: 'primary', workspaceRootPath: 'C:/wiki' }
    )
    coordinator.handleSymbolNavigate('primary', diffTab.id, {
      symbolName: 'greet',
      lineNumber: 2,
      columnStart: 0,
      columnEnd: 5,
      side: 'new',
      clientX: 10,
      clientY: 20,
      shiftKey: false
    })
    await vi.waitFor(() => {
      expect(coordinator.getSnapshot().jumpTargetByPane.primary?.kind).toBe('snapshot')
    })
    const activeAfterDiffJump = tabStore.getActiveTab('primary')
    expect(activeAfterDiffJump?.kind).toBe('snapshot')
    if (activeAfterDiffJump?.kind === 'snapshot') {
      expect(activeAfterDiffJump.snapshot.request.scope).toEqual({
        kind: 'git-ref',
        ref: 'abc1234',
        displayRef: 'abc1234'
      })
    }

    // 7. Workspace switch clears symbol navigation states
    coordinator.resetForWorkspaceSwitch()
    const resetSnap = coordinator.getSnapshot()
    expect(resetSnap.candidatePopover).toBeNull()
    expect(resetSnap.notFoundTooltip).toBeNull()
    expect(resetSnap.contextMenu).toBeNull()
    expect(resetSnap.referencesState.status).toBe('idle')

    coordinator.dispose()
  })

  it('resolves active palette scope and jumps to palette matches across working-tree, diff, and snapshot tabs', async () => {
    const { coordinator, tabStore, openDocument } = setupNavigation()
    const commitDiffReq = {
      kind: 'commit' as const,
      commitHash: 'abc1234',
      shortHash: 'abc1234',
      path: 'src/a.ts',
      status: 'M' as const
    }
    coordinator.setRuntimeContext({
      workspaceRootPath: 'C:/wiki',
      diffsByKey: {
        [formatGitDiffTabKey(commitDiffReq)]: {
          status: 'loaded',
          diff: {
            path: 'src/a.ts',
            isBinary: false,
            rawPatch: '@@ -1,1 +1,2 @@\n const x = 1\n+const y = 2\n'
          } as never
        }
      },
      openSnapshotTab: (request, options) => tabStore.openSnapshotTab(request, options),
      getActiveDiffChangedFiles: () => new Set(['src/b.ts'])
    })

    openDocument('C:/wiki/src/a.ts', 'const x = 1\n')
    const docScope = coordinator.resolveActivePaletteScope()
    expect(docScope.scope).toEqual({ kind: 'working-tree' })
    expect(docScope.scopeLabel).toBe('워킹트리')
    expect(docScope.currentFilePath).toBe('src/a.ts')

    // Jump in working-tree scope
    coordinator.jumpToPaletteMatch(
      {
        path: 'src/defs.ts',
        lineNumber: 5,
        columnStart: 9,
        columnEnd: 14,
        lineText: 'function hello() {}'
      },
      docScope,
      false
    )
    await vi.waitFor(() => {
      const target = coordinator.getSnapshot().jumpTargetByPane.primary
      expect(target?.kind).toBe('document-search')
      if (target?.kind === 'document-search') {
        expect(target.request.lineNumber).toBe(5)
      }
    })
    expect(coordinator.getSnapshot().historyByPane.primary.canGoBack).toBe(true)

    // Diff tab scope
    const diffTab = tabStore.openDiffTab(
      { kind: 'commit', commitHash: 'abc1234', shortHash: 'abc1234', path: 'src/a.ts', status: 'M' },
      { paneId: 'primary', workspaceRootPath: 'C:/wiki' }
    )
    const diffScope = coordinator.resolveActivePaletteScope()
    expect(diffScope.scope).toEqual({ kind: 'git-ref', ref: 'abc1234', displayRef: 'abc1234' })
    expect(diffScope.changedFilePaths).toEqual(new Set(['src/a.ts', 'src/b.ts']))
    expect(diffScope.diffTabId).toBe(diffTab.id)
    expect(diffScope.isInCurrentDiffHunk?.('src/a.ts', 2)).toBe(true)
    expect(diffScope.isInCurrentDiffHunk?.('src/a.ts', 1)).toBe(false)

    // Jump to line inside diff hunk -> diff jump target
    coordinator.jumpToPaletteMatch(
      {
        path: 'src/a.ts',
        lineNumber: 2,
        columnStart: 6,
        columnEnd: 7,
        lineText: 'const y = 2'
      },
      diffScope,
      false
    )
    const diffTarget = coordinator.getSnapshot().jumpTargetByPane.primary
    expect(diffTarget?.kind).toBe('diff')
    if (diffTarget?.kind === 'diff') {
      expect(diffTarget.request.lineNumber).toBe(2)
    }

    // Jump to another file in commit scope -> opens snapshot tab
    coordinator.jumpToPaletteMatch(
      {
        path: 'src/b.ts',
        lineNumber: 10,
        columnStart: 0,
        columnEnd: 4,
        lineText: 'export const b = 1'
      },
      diffScope,
      true
    )
    const snapTarget = coordinator.getSnapshot().jumpTargetByPane.primary
    expect(snapTarget?.kind).toBe('snapshot')
    if (snapTarget?.kind === 'snapshot') {
      expect(snapTarget.request.lineNumber).toBe(10)
    }
    const snapTab = tabStore.getActiveTab('primary')
    expect(snapTab?.kind).toBe('snapshot')

    // Snapshot tab scope
    const snapScope = coordinator.resolveActivePaletteScope()
    expect(snapScope.scope).toEqual({ kind: 'git-ref', ref: 'abc1234', displayRef: 'abc1234' })
    expect(snapScope.currentFilePath).toBe('src/b.ts')

    coordinator.dispose()
  })

  it('handles markdown link navigation for same-doc headings, relative files, external URLs, and stale cancellation', async () => {
    const bufferStore = new DocumentBufferStore()
    const tabStore = new PaneTabStore()
    const openExternalUrl = vi.fn().mockResolvedValue(true)
    const reportErrorBanner = vi.fn()

    let resolveSlowOpen!: (doc: OpenedWorkspaceDocument | null) => void
    const slowOpenPromise = new Promise<OpenedWorkspaceDocument | null>((resolve) => {
      resolveSlowOpen = resolve
    })

    const openDoc = (filePath: string, content: string, paneId?: PaneId): OpenedWorkspaceDocument => {
      const name = filePath.split('/').pop() ?? filePath
      const buffer = bufferStore.openBuffer({ kind: 'workspace', path: filePath, name, content })
      const tab = tabStore.openTab(buffer.key, { paneId, mode: 'raw' })
      return { paneId: paneId ?? tabStore.getSnapshot().activePaneId, tab, buffer }
    }

    const coordinator = new PaneNavigationCoordinator({
      tabStore,
      bufferStore,
      openWorkspaceFile: async (target, targetPaneId) => {
        const filePath = typeof target === 'string' ? target : target.path
        if (filePath.includes('slow.md')) {
          return slowOpenPromise
        }
        return openDoc(filePath, '# Other\n\n## Target\nBody', targetPaneId)
      },
      openExternalUrl,
      reportErrorBanner
    })
    coordinator.setRuntimeContext({ workspaceRootPath: 'C:/wiki' })

    const mainDoc = openDoc('C:/wiki/guide.md', '# Intro\n\n## Details\nBody')

    // 1. Same-doc heading
    coordinator.navigateMarkdownLink('primary', mainDoc.tab.id, '#details')
    const sameDocTarget = coordinator.getSnapshot().jumpTargetByPane.primary
    expect(sameDocTarget?.kind).toBe('outline')
    if (sameDocTarget?.kind === 'outline') {
      expect(sameDocTarget.request.slug).toBe('details')
    }
    expect(reportErrorBanner).toHaveBeenCalledWith(null)

    // 2. Missing same-doc heading
    coordinator.navigateMarkdownLink('primary', mainDoc.tab.id, '#missing')
    expect(reportErrorBanner).toHaveBeenCalledWith('섹션을 찾을 수 없습니다: #missing')

    // 3. External URL
    coordinator.navigateMarkdownLink('primary', mainDoc.tab.id, 'https://example.com')
    expect(openExternalUrl).toHaveBeenCalledWith('https://example.com')

    // 4. Relative workspace file with heading
    coordinator.navigateMarkdownLink('primary', mainDoc.tab.id, './other.md#target')
    await vi.waitFor(() => {
      const target = coordinator.getSnapshot().jumpTargetByPane.primary
      expect(target?.kind).toBe('outline')
      if (target?.kind === 'outline') {
        expect(target.request.slug).toBe('target')
      }
    })

    // 5. Stale in-flight workspace file link cancelled on workspace switch
    coordinator.navigateMarkdownLink('primary', mainDoc.tab.id, './slow.md#target')
    coordinator.resetForWorkspaceSwitch()
    const slowDoc = openDoc('C:/wiki/slow.md', '# Slow\n\n## Target\nText')
    resolveSlowOpen(slowDoc)
    await Promise.resolve()
    expect(coordinator.getSnapshot().jumpTargetByPane.primary).toBeNull()

    coordinator.dispose()
  })

  it('maintains independent jumpTargetByPane state for primary and secondary panes', async () => {
    const { tabStore, coordinator, openDocument } = setupNavigation()
    const primaryDoc = openDocument('C:/wiki/primary.md', '# Intro\n\n## Details\nBody', 'primary')
    const secondarySeed = openDocument('C:/wiki/seed.md', '# Seed', 'primary')
    tabStore.splitWithTab('primary', secondarySeed.tab.id, 'horizontal')
    tabStore.focusPane('primary')
    const secondaryDiff = { kind: 'unstaged' as const, path: 'src/a.ts', status: 'M' as const }

    coordinator.selectOutlineHeading(DETAILS_HEADING, 1)
    expect(coordinator.getSnapshot().jumpTargetByPane.primary?.kind).toBe('outline')
    expect(coordinator.getSnapshot().jumpTargetByPane.secondary).toBeNull()

    tabStore.focusPane('secondary')
    await coordinator.openSearchLineMatch(
      { path: 'C:/wiki/secondary.md', name: 'secondary.md' },
      { lineNumber: 2, lineOffset: 0, lineText: 'Alpha line', matches: [{ start: 0, end: 5 }] },
      'Alpha',
      DEFAULT_SEARCH_MATCH_OPTIONS
    )

    const snap = coordinator.getSnapshot()
    expect(snap.jumpTargetByPane.primary?.kind).toBe('outline')
    expect(snap.jumpTargetByPane.primary?.tabId).toBe(primaryDoc.tab.id)
    expect(snap.jumpTargetByPane.secondary?.kind).toBe('document-search')

    // Diff jump in secondary does not clobber primary outline target
    const diffTab = tabStore.openDiffTab(secondaryDiff, { paneId: 'secondary' })
    coordinator.jumpToDiffLine('secondary', diffTab.id, 12, 'new')
    expect(coordinator.getSnapshot().jumpTargetByPane.primary?.kind).toBe('outline')
    expect(coordinator.getSnapshot().jumpTargetByPane.secondary?.kind).toBe('diff')

    coordinator.dispose()
  })
})
