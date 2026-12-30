import { describe, expect, it, vi } from 'vitest'
import type { GitDiffDocumentContents, GitDiffRequest, GitFileDiff } from '@shared/git'
import type { GitBlobSnapshot, GitBlobSnapshotRequest } from '@shared/symbol'
import { PaneTabStore, formatGitSnapshotTabKey } from './PaneTabStore'
import { formatGitDiffTabKey } from '../utils/gitFilePresentation'
import {
  VirtualTabRuntime,
  type VirtualTabGitAdapter,
  type VirtualTabWorkspaceAdapter
} from './VirtualTabRuntime'

function createDeferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function makeDiff(path: string, rawPatch = `diff --git a/${path} b/${path}\n+line\n`): GitFileDiff {
  return {
    path,
    status: 'M',
    isBinary: false,
    isTruncated: false,
    existsInWorkspace: true,
    rawPatch
  }
}

function makeSnapshot(
  request: GitBlobSnapshotRequest,
  content = 'export const x = 1\n'
): GitBlobSnapshot {
  return {
    path: request.path,
    scope: request.scope,
    isBinary: false,
    isTruncated: false,
    existsInWorkspace: true,
    encoding: 'utf-8',
    content
  }
}

function createInMemoryVirtualTabHarness(initialRoot: string | null = '/repo') {
  const tabStore = new PaneTabStore()
  const diffCalls: Array<{ rootPath: string; request: GitDiffRequest }> = []
  const diffContentsCalls: Array<{ rootPath: string; request: GitDiffRequest }> = []
  const snapshotCalls: Array<{ rootPath: string; request: GitBlobSnapshotRequest }> = []
  const openedFiles: Array<{ filePath: string; targetPaneId?: string; explicitName?: string }> = []

  const diffHandler = vi.fn(
    async (rootPath: string, request: GitDiffRequest): Promise<GitFileDiff> => {
      diffCalls.push({ rootPath, request })
      return makeDiff(request.path)
    }
  )
  const snapshotHandler = vi.fn(
    async (rootPath: string, request: GitBlobSnapshotRequest): Promise<GitBlobSnapshot> => {
      snapshotCalls.push({ rootPath, request })
      return makeSnapshot(request)
    }
  )

  const diffContentsHandler = vi.fn(
    async (rootPath: string, request: GitDiffRequest): Promise<GitDiffDocumentContents> => {
      diffContentsCalls.push({ rootPath, request })
      return {
        oldContent: `old:${request.path}`,
        newContent: `new:${request.path}`,
        oldLabel: 'HEAD',
        newLabel: 'Working Tree',
        isBinary: false,
        isTruncated: false
      }
    }
  )

  const gitAdapter: VirtualTabGitAdapter = {
    diff: diffHandler,
    diffContents: diffContentsHandler,
    readBlobSnapshot: snapshotHandler
  }

  const workspaceAdapter: VirtualTabWorkspaceAdapter = {
    openWorkspaceFile: (filePath, targetPaneId, explicitName) => {
      openedFiles.push({ filePath, targetPaneId, explicitName })
    }
  }

  const runtime = new VirtualTabRuntime({
    git: gitAdapter,
    workspace: workspaceAdapter,
    tabs: {
      getLayout: () => tabStore.getSnapshot(),
      subscribe: (listener) => tabStore.subscribe(listener)
    },
    workspaceRootPath: initialRoot,
    maxCacheEntries: 2,
    maxCacheBytes: 100
  })

  return {
    tabStore,
    runtime,
    diffCalls,
    diffContentsCalls,
    snapshotCalls,
    openedFiles,
    diffHandler,
    diffContentsHandler,
    snapshotHandler
  }
}

const flushMicrotasks = async (): Promise<void> => {
  await Promise.resolve()
  await Promise.resolve()
}

describe('VirtualTabRuntime', () => {
  it('hydrates open diff and snapshot tabs, prunes closed tabs, and surfaces fetch errors', async () => {
    const harness = createInMemoryVirtualTabHarness('/repo')
    const dispose = harness.runtime.start()

    const diffReq: GitDiffRequest = { kind: 'unstaged', path: 'docs/a.md', status: 'M' }
    const diffKey = formatGitDiffTabKey(diffReq)
    const snapReq: GitBlobSnapshotRequest = {
      path: 'src/util.ts',
      scope: { kind: 'git-ref', ref: 'abc1234', displayRef: 'abc1234' }
    }
    const snapKey = formatGitSnapshotTabKey(snapReq)

    const diffDeferred = createDeferred<GitFileDiff>()
    const snapDeferred = createDeferred<GitBlobSnapshot>()
    harness.diffHandler.mockImplementationOnce(() => diffDeferred.promise)
    harness.snapshotHandler.mockImplementationOnce(() => snapDeferred.promise)

    harness.tabStore.openDiffTab(diffReq, { pinned: true })
    harness.tabStore.openSnapshotTab(snapReq, { pinned: true })

    expect(harness.runtime.getSnapshot().diffTabsByKey[diffKey]).toEqual({
      patch: { status: 'loading' },
      documentPath: '/repo/docs/a.md'
    })
    expect(harness.runtime.getSnapshot().snapshotsByKey[snapKey]).toEqual({ status: 'loading' })

    const expectedDiff = makeDiff('docs/a.md', '@@ -1 +1 @@\n+hello\n')
    const expectedSnap = makeSnapshot(snapReq, 'export const y = 2\n')
    diffDeferred.resolve(expectedDiff)
    snapDeferred.reject(new Error('blob missing'))
    await Promise.resolve()
    await Promise.resolve()

    expect(harness.runtime.getSnapshot().diffTabsByKey[diffKey]).toEqual({
      patch: { status: 'loaded', diff: expectedDiff },
      documentPath: '/repo/docs/a.md'
    })
    expect(harness.runtime.getSnapshot().snapshotsByKey[snapKey]).toEqual({
      status: 'error',
      errorMessage: 'blob missing'
    })

    // Closing tabs prunes their runtime state
    const layout = harness.tabStore.getSnapshot()
    for (const tab of layout.panes.primary.tabs) {
      harness.tabStore.closeTab('primary', tab.id)
    }

    expect(harness.runtime.getSnapshot().diffTabsByKey[diffKey]).toBeUndefined()
    expect(harness.runtime.getSnapshot().snapshotsByKey[snapKey]).toBeUndefined()

    // Re-opening snapshot tab after error retries fetch (errors are not cached)
    harness.snapshotHandler.mockResolvedValueOnce(expectedSnap)
    harness.tabStore.openSnapshotTab(snapReq, { pinned: true })
    await Promise.resolve()
    await Promise.resolve()
    expect(harness.runtime.getSnapshot().snapshotsByKey[snapKey]).toEqual({
      status: 'loaded',
      snapshot: expectedSnap
    })

    dispose()
  })

  it('shares a bounded immutable LRU cache across diff and snapshot tabs, protects open tabs, and prunes removed stashes', async () => {
    const harness = createInMemoryVirtualTabHarness('/repo')
    const dispose = harness.runtime.start()

    const commitDiffReq: GitDiffRequest = {
      kind: 'commit',
      commitHash: 'c1',
      shortHash: 'c1',
      path: 'a.md',
      status: 'M'
    }
    const snapRefReq: GitBlobSnapshotRequest = {
      path: 'b.ts',
      scope: { kind: 'git-ref', ref: 'c1', displayRef: 'c1' }
    }
    const stashSnapReq: GitBlobSnapshotRequest = {
      path: 'c.ts',
      scope: { kind: 'git-ref', ref: 'stash@{0}', displayRef: 'stash@{0}' },
      stashHash: 'stash-hash-0'
    }
    const commitDiffKey = formatGitDiffTabKey(commitDiffReq)
    const snapRefKey = formatGitSnapshotTabKey(snapRefReq)
    const stashSnapKey = formatGitSnapshotTabKey(stashSnapReq)

    // Open commit diff (kept open -> protected from LRU eviction) and snapRef (then close it)
    harness.tabStore.openDiffTab(commitDiffReq, { pinned: true })
    harness.tabStore.openSnapshotTab(snapRefReq, { pinned: true })
    await Promise.resolve()
    await Promise.resolve()
    expect(harness.diffHandler).toHaveBeenCalledTimes(1)
    expect(harness.snapshotHandler).toHaveBeenCalledTimes(1)

    // Close snapRef tab (now cached, not open)
    const snapTab = harness.tabStore.getSnapshot().panes.primary.tabs.find((t) => t.kind === 'snapshot')!
    harness.tabStore.closeTab('primary', snapTab.id)

    // Re-open snapRef -> served from cache without network call
    harness.tabStore.openSnapshotTab(snapRefReq, { pinned: true })
    expect(harness.runtime.getSnapshot().snapshotsByKey[snapRefKey]?.status).toBe('loaded')
    expect(harness.snapshotHandler).toHaveBeenCalledTimes(1)

    // Close snapRef again, then open stashSnap + another branch-compare diff to exceed maxCacheEntries=2
    const snapTab2 = harness.tabStore.getSnapshot().panes.primary.tabs.find((t) => t.kind === 'snapshot')!
    harness.tabStore.closeTab('primary', snapTab2.id)

    harness.tabStore.openSnapshotTab(stashSnapReq, { pinned: true })
    await Promise.resolve()
    await Promise.resolve()

    const compareDiffReq: GitDiffRequest = {
      kind: 'branch-compare',
      baseRef: 'main',
      compareRef: 'feat',
      mode: 'three-dot',
      path: 'd.md',
      status: 'M'
    }
    harness.tabStore.openDiffTab(compareDiffReq, { pinned: true })
    await Promise.resolve()
    await Promise.resolve()

    // commitDiff (open) was protected; snapRef (closed LRU) was evicted when maxCacheEntries=2 was exceeded
    expect(harness.runtime.getSnapshot().diffTabsByKey[commitDiffKey]?.patch.status).toBe('loaded')
    harness.tabStore.openSnapshotTab(snapRefReq, { pinned: true })
    await Promise.resolve()
    await Promise.resolve()
    expect(harness.snapshotHandler).toHaveBeenCalledTimes(3) // snapRef + stashSnap + snapRef re-fetch

    // Prune stash-hash-0 -> stashSnap is evicted from cache
    const stashTab = harness.tabStore
      .getSnapshot()
      .panes.primary.tabs.find((t) => t.kind === 'snapshot' && t.snapshot.request.stashHash === 'stash-hash-0')!
    harness.tabStore.closeTab('primary', stashTab.id)
    harness.runtime.pruneStashes(new Set())
    harness.tabStore.openSnapshotTab(stashSnapReq, { pinned: true })
    await Promise.resolve()
    await Promise.resolve()
    expect(harness.snapshotHandler).toHaveBeenCalledTimes(4)
    expect(harness.runtime.getSnapshot().snapshotsByKey[stashSnapKey]?.status).toBe('loaded')

    // Workspace switch clears cache & state
    for (const tab of [...harness.tabStore.getSnapshot().panes.primary.tabs]) {
      harness.tabStore.closeTab('primary', tab.id)
    }
    harness.runtime.setWorkspaceContext('/other-repo', '/other-repo')
    expect(harness.runtime.getSnapshot().diffTabsByKey).toEqual({})
    expect(harness.runtime.getSnapshot().snapshotsByKey).toEqual({})

    dispose()
  })

  it('refreshes working-tree diffs and git-index snapshots silently, drops stale responses, and opens target files safely', async () => {
    const harness = createInMemoryVirtualTabHarness('/repo')
    const dispose = harness.runtime.start()

    const untrackedReq: GitDiffRequest = { kind: 'unstaged', path: 'notes.md', status: '?' }
    const indexSnapReq: GitBlobSnapshotRequest = {
      path: 'notes.md',
      scope: { kind: 'git-index', displayRef: 'Staged' }
    }
    const untrackedKey = formatGitDiffTabKey(untrackedReq)
    const indexSnapKey = formatGitSnapshotTabKey(indexSnapReq)

    harness.tabStore.openDiffTab(untrackedReq, { pinned: true })
    harness.tabStore.openSnapshotTab(indexSnapReq, { pinned: true })
    await Promise.resolve()
    await Promise.resolve()

    expect(harness.runtime.getSnapshot().diffTabsByKey[untrackedKey]?.patch.status).toBe('loaded')
    expect(harness.runtime.getSnapshot().snapshotsByKey[indexSnapKey]?.status).toBe('loaded')

    // Trigger working-tree invalidation with a deferred diff response, then supersede it
    const staleDiff = createDeferred<GitFileDiff>()
    const freshDiff = makeDiff('notes.md', '@@ -1 +1 @@\n+fresh\n')
    harness.diffHandler.mockImplementationOnce(() => staleDiff.promise)
    harness.runtime.invalidateWorkingTree({
      isRepo: true,
      repoRoot: '/repo',
      branch: 'main',
      isDetached: false,
      isUnborn: false,
      ahead: 0,
      behind: 0,
      hasUpstream: false,
      hasConflicts: false,
      staged: [],
      unstaged: [],
      untracked: []
    })
    // Silent refresh should NOT revert loaded state to 'loading'
    expect(harness.runtime.getSnapshot().diffTabsByKey[untrackedKey]?.patch.status).toBe('loaded')
    // Previously untracked file not in untracked/unstaged is queried as status 'M'
    expect(harness.diffHandler).toHaveBeenLastCalledWith('/repo', {
      kind: 'unstaged',
      path: 'notes.md',
      status: 'M'
    })

    // Supersede with a newer invalidation before stale resolves
    harness.diffHandler.mockResolvedValueOnce(freshDiff)
    harness.runtime.invalidateWorkingTree(null)
    await Promise.resolve()
    await Promise.resolve()
    expect(harness.runtime.getSnapshot().diffTabsByKey[untrackedKey]?.patch).toEqual({
      status: 'loaded',
      diff: freshDiff
    })

    // Stale response resolving later must not overwrite freshDiff
    staleDiff.resolve(makeDiff('notes.md', '@@ -1 +1 @@\n+stale\n'))
    await Promise.resolve()
    expect(harness.runtime.getSnapshot().diffTabsByKey[untrackedKey]?.patch).toEqual({
      status: 'loaded',
      diff: freshDiff
    })

    // openDiffTargetFile & openSnapshotTargetFile resolve inside workspace and ignore outside-workspace paths
    harness.runtime.setWorkspaceContext('/repo/wiki', '/repo')
    harness.runtime.openDiffTargetFile('wiki/docs/guide.md')
    harness.runtime.openDiffTargetFile('outside/secret.md')
    harness.runtime.openSnapshotTargetFile('wiki/src/index.ts')
    expect(harness.openedFiles).toEqual([
      { filePath: '/repo/wiki/docs/guide.md', targetPaneId: undefined, explicitName: 'guide.md' },
      { filePath: '/repo/wiki/src/index.ts', targetPaneId: undefined, explicitName: 'index.ts' }
    ])

    dispose()
  })

  it('loads diffContents on-demand only for rendered markdown tabs, caches immutable entries, prunes stashes, and invalidates working tree', async () => {
    const harness = createInMemoryVirtualTabHarness()
    const dispose = harness.runtime.start()

    // 1. Opening markdown diff in default side-by-side mode does NOT fetch diffContents
    const unstagedReq: GitDiffRequest = { kind: 'unstaged', path: 'docs/guide.md', status: 'M' }
    const unstagedKey = formatGitDiffTabKey(unstagedReq)
    const tab = harness.tabStore.openDiffTab(unstagedReq, { pinned: true })
    await flushMicrotasks()
    expect(harness.diffCalls).toHaveLength(1)
    expect(harness.diffContentsCalls).toHaveLength(0)
    expect(harness.runtime.getSnapshot().diffTabsByKey[unstagedKey]?.contents).toBeUndefined()

    // 2. Switching to 'rendered' fetches diffContents on-demand and attaches it to the resolved diff tab
    harness.tabStore.updateDiffTabViewMode('primary', tab.id, 'rendered')
    await flushMicrotasks()
    expect(harness.diffContentsCalls).toHaveLength(1)
    expect(harness.runtime.getSnapshot().diffTabsByKey[unstagedKey]?.contents).toEqual({
      status: 'loaded',
      contents: {
        oldContent: 'old:docs/guide.md',
        newContent: 'new:docs/guide.md',
        oldLabel: 'HEAD',
        newLabel: 'Working Tree',
        isBinary: false,
        isTruncated: false
      }
    })
    expect(harness.runtime.getSnapshot().diffTabsByKey[unstagedKey]?.documentPath).toBe(
      '/repo/docs/guide.md'
    )

    // 2b. Switching back to 'side-by-side' clears optional contents from resolved diff tab
    harness.tabStore.updateDiffTabViewMode('primary', tab.id, 'side-by-side')
    await flushMicrotasks()
    expect(harness.runtime.getSnapshot().diffTabsByKey[unstagedKey]?.contents).toBeUndefined()

    // Switch back to 'rendered' for working-tree invalidation check
    harness.tabStore.updateDiffTabViewMode('primary', tab.id, 'rendered')
    await flushMicrotasks()
    expect(harness.diffContentsCalls).toHaveLength(2)

    // 3. Mutable unstaged diffContents re-fetches on invalidateWorkingTree
    harness.runtime.invalidateWorkingTree()
    await flushMicrotasks()
    expect(harness.diffContentsCalls).toHaveLength(3)

    // 4. Immutable stash diffContents is cached across close/reopen and pruned when stashHash is removed
    const stashReq: GitDiffRequest = {
      kind: 'stash',
      stashRef: 'stash@{0}',
      stashHash: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      path: 'docs/stashed.md',
      status: 'M'
    }
    const stashTab = harness.tabStore.openDiffTab(stashReq, { pinned: true, viewMode: 'rendered' })
    await flushMicrotasks()
    expect(harness.diffContentsCalls).toHaveLength(4)

    harness.tabStore.closeTab('primary', stashTab.id)
    harness.tabStore.openDiffTab(stashReq, { pinned: true, viewMode: 'rendered' })
    await flushMicrotasks()
    expect(harness.diffContentsCalls).toHaveLength(4)

    harness.tabStore.reconcileStashDiffTabs([])
    harness.runtime.pruneStashes(new Set())
    harness.tabStore.openDiffTab(stashReq, { pinned: true, viewMode: 'rendered' })
    await flushMicrotasks()
    expect(harness.diffContentsCalls).toHaveLength(5)

    // 5. Resolved documentPath is undefined for files outside the workspace subfolder
    harness.runtime.setWorkspaceContext('/repo/wiki', '/repo')
    const outsideDiffReq: GitDiffRequest = { kind: 'unstaged', path: 'outside/secret.md', status: 'M' }
    harness.tabStore.openDiffTab(outsideDiffReq, { pinned: true })
    await flushMicrotasks()
    expect(
      harness.runtime.getSnapshot().diffTabsByKey[formatGitDiffTabKey(outsideDiffReq)]?.documentPath
    ).toBeUndefined()

    dispose()
  })

  it('strips only loading entries on dispose while preserving loaded and error diffTabsByKey entries', async () => {
    const harness = createInMemoryVirtualTabHarness('/repo')
    const dispose = harness.runtime.start()

    const loadedReq: GitDiffRequest = { kind: 'unstaged', path: 'docs/loaded.md', status: 'M' }
    const loadingReq: GitDiffRequest = { kind: 'unstaged', path: 'docs/loading.md', status: 'M' }
    const loadedKey = formatGitDiffTabKey(loadedReq)
    const loadingKey = formatGitDiffTabKey(loadingReq)

    const loadedDiff = makeDiff('docs/loaded.md', '@@ -1 +1 @@\n+kept\n')
    const pendingDiff = createDeferred<GitFileDiff>()
    const pendingContents = createDeferred<GitDiffDocumentContents>()

    harness.diffHandler.mockResolvedValueOnce(loadedDiff)
    harness.diffContentsHandler.mockImplementationOnce(() => pendingContents.promise)
    harness.tabStore.openDiffTab(loadedReq, { pinned: true, viewMode: 'rendered' })
    await flushMicrotasks()

    harness.diffHandler.mockImplementationOnce(() => pendingDiff.promise)
    harness.tabStore.openDiffTab(loadingReq, { pinned: true })

    expect(harness.runtime.getSnapshot().diffTabsByKey[loadedKey]?.patch.status).toBe('loaded')
    expect(harness.runtime.getSnapshot().diffTabsByKey[loadedKey]?.contents?.status).toBe('loading')
    expect(harness.runtime.getSnapshot().diffTabsByKey[loadingKey]?.patch.status).toBe('loading')

    dispose()

    expect(harness.runtime.getSnapshot().diffTabsByKey[loadedKey]).toEqual({
      patch: { status: 'loaded', diff: loadedDiff },
      documentPath: '/repo/docs/loaded.md'
    })
    expect(harness.runtime.getSnapshot().diffTabsByKey[loadingKey]).toBeUndefined()
  })
})
