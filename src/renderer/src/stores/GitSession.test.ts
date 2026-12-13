import { describe, expect, it, vi } from 'vitest'
import {
  createEmptyGitStatus,
  type GitCommitDetail,
  type GitDiffRequest,
  type GitFileDiff,
  type GitGraphCommit,
  type GitStashCreateOptions,
  type GitStashDetail,
  type GitStashEntry,
  type GitStatus
} from '@shared/git'
import type { WikiGitApi } from '@shared/ipc'
import { formatGitDiffTabKey } from '../utils/gitFilePresentation'
import * as rendererLogger from '../logging/rendererLogger'
import {
  computeGitSectionLayout,
  GitSession,
  type GitBufferCollaborator,
  type GitConfirmCollaborator,
  type GitDiffTabsCollaborator
} from './GitSession'
import { PaneTabStore } from './PaneTabStore'

function createDeferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function makeStatus(branch: string, ahead = 0, repoRoot = 'C:/wiki'): GitStatus {
  return {
    ...createEmptyGitStatus(true, repoRoot),
    branch,
    hasUpstream: true,
    ahead
  }
}

function makeCommit(hash: string): GitGraphCommit {
  return {
    hash,
    shortHash: hash.slice(0, 7),
    parents: [],
    subject: `commit ${hash}`,
    authorName: 'Tester',
    committedAt: '2026-11-15T12:00:00+09:00',
    refs: []
  }
}

function makeCommitDetail(hash: string): GitCommitDetail {
  return {
    hash,
    shortHash: hash.slice(0, 7),
    parents: [],
    subject: `commit ${hash}`,
    body: `Detail body for ${hash}`,
    authorName: 'Tester',
    authorEmail: 'tester@example.com',
    committedAt: '2026-11-15T12:00:00+09:00',
    files: [{ path: `${hash}.md`, status: 'A' }]
  }
}

function createTestGitApi(overrides: Partial<WikiGitApi> = {}): WikiGitApi {
  const statusFn = overrides.status ?? vi.fn(async (ws: string) => makeStatus('main', 0, ws))
  return {
    status: statusFn,
    init: vi.fn(async (ws) => makeStatus('main', 0, ws)),
    stage: vi.fn(async (ws) => makeStatus('main', 0, ws)),
    stageAll: vi.fn(async (ws) => makeStatus('main', 0, ws)),
    unstage: vi.fn(async (ws) => makeStatus('main', 0, ws)),
    unstageAll: vi.fn(async (ws) => makeStatus('main', 0, ws)),
    discard: vi.fn(async (ws) => makeStatus('main', 0, ws)),
    discardAll: vi.fn(async (ws) => makeStatus('main', 0, ws)),
    commit: vi.fn(async (ws) => makeStatus('main', 0, ws)),
    branches: vi.fn(async () => ({ current: 'main', isDetached: false, branches: [] })),
    checkout: vi.fn(async (ws) => makeStatus('main', 0, ws)),
    pull: vi.fn(async (ws) => makeStatus('main', 0, ws)),
    push: vi.fn(async (ws) => makeStatus('main', 0, ws)),
    fetch: vi.fn(async (ws) => makeStatus('main', 0, ws)),
    autoFetch: overrides.autoFetch ?? vi.fn(async (ws) => ({ status: await statusFn(ws) })),
    sync: vi.fn(async (ws) => ({
      status: makeStatus('main', 0, ws),
      pulled: true,
      pushed: true,
      summary: 'ok'
    })),
    log: vi.fn(async () => ({ commits: [], hasMore: false })),
    commitDetail: vi.fn(async (_ws, hash) => makeCommitDetail(hash)),
    diff: vi.fn(async (_ws, req: GitDiffRequest) => ({
      path: req.path,
      ...(req.origPath ? { origPath: req.origPath } : {}),
      status: req.status,
      isBinary: false,
      isTruncated: false,
      existsInWorkspace: true,
      rawPatch: ''
    })),
    diffContents: vi.fn(async () => ({
      oldContent: null,
      newContent: null,
      oldLabel: 'HEAD',
      newLabel: 'Working Tree',
      isBinary: false,
      isTruncated: false
    })),
    readBlobSnapshot: vi.fn(async (_ws, req) => ({
      path: req.path,
      scope: req.scope,
      isBinary: false,
      isTruncated: false,
      existsInWorkspace: true,
      encoding: 'utf-8' as const,
      content: ''
    })),
    compareRefs: vi.fn(async () => ({
      defaultBaseRef: 'main',
      currentRef: 'main',
      worktrees: [],
      localBranches: [],
      remoteBranches: []
    })),
    compareSummary: vi.fn(async (_ws, req) => ({
      baseRef: req.baseRef,
      compareRef: req.compareRef,
      mode: req.mode,
      mergeBaseHash: null,
      totalAdditions: 0,
      totalDeletions: 0,
      files: [],
      commits: []
    })),
    stashList: vi.fn(async () => []),
    stashDetail: vi.fn(async (_ws, ref) => ({
      ref,
      hash: '0000000000000000000000000000000000000000',
      branch: null,
      message: '',
      createdAt: '',
      files: []
    })),
    stashCreate: vi.fn(async (ws) => makeStatus('main', 0, ws)),
    stashApply: vi.fn(async (ws) => makeStatus('main', 0, ws)),
    stashPop: vi.fn(async (ws) => makeStatus('main', 0, ws)),
    stashDrop: vi.fn(async () => []),
    stashClear: vi.fn(async () => []),
    ...overrides
  }
}

function createStubDiffTabs(): GitDiffTabsCollaborator {
  return {
    openDiffTab: vi.fn(),
    closeAllUnstagedDiffTabs: vi.fn(),
    closeUnstagedDiffTabsForPaths: vi.fn(),
    closeUnstagedDiffTabsExcept: vi.fn(),
    closeStagedDiffTabsExcept: vi.fn(),
    reconcileStashDiffTabs: vi.fn(),
    onWorkingTreeInvalidated: vi.fn(),
    onStashesPruned: vi.fn()
  }
}

function createStubBuffers(overrides: Partial<GitBufferCollaborator> = {}): GitBufferCollaborator {
  return {
    getDirtySummary: vi.fn(() => null),
    saveDirtyBuffers: vi.fn(async () => true),
    prepareDiscardPaths: vi.fn(async () => undefined),
    finishDiscardPaths: vi.fn(async () => undefined),
    reconcileWithDisk: vi.fn(async () => []),
    openWorkspaceFile: vi.fn(),
    ...overrides
  }
}

function createStubConfirm(overrides: Partial<GitConfirmCollaborator> = {}): GitConfirmCollaborator {
  return {
    confirmAction: vi.fn(async () => true),
    confirmUnsavedChanges: vi.fn(async () => true),
    isDialogOpen: vi.fn(() => false),
    ...overrides
  }
}

function createPaneTabDiffAdapter(
  tabStore: PaneTabStore,
  hooks: Pick<GitDiffTabsCollaborator, 'onWorkingTreeInvalidated' | 'onStashesPruned'> = {}
): GitDiffTabsCollaborator {
  return {
    openDiffTab: (request) => tabStore.openDiffTab(request),
    closeAllUnstagedDiffTabs: tabStore.closeAllUnstagedDiffTabs,
    closeUnstagedDiffTabsForPaths: tabStore.closeUnstagedDiffTabsForPaths,
    closeUnstagedDiffTabsExcept: tabStore.closeUnstagedDiffTabsExcept,
    closeStagedDiffTabsExcept: tabStore.closeStagedDiffTabsExcept,
    reconcileStashDiffTabs: tabStore.reconcileStashDiffTabs,
    ...hooks
  }
}

async function flushAsync(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}

describe('GitSession', () => {
  it('loads workspace Git state, handles non-repo init, skips watcher refresh while mutating, and discards stale responses across workspace switches', async () => {
    const firstStatus = createDeferred<GitStatus>()
    const pullDeferred = createDeferred<GitStatus>()
    let isRepo = false
    const statusMock = vi
      .fn<(ws: string) => Promise<GitStatus>>()
      .mockImplementationOnce(() => firstStatus.promise)
      .mockImplementation(async (ws) =>
        isRepo ? makeStatus('main', 0, ws) : createEmptyGitStatus(false, ws)
      )
    const initMock = vi.fn(async (ws: string) => {
      isRepo = true
      return makeStatus('main', 0, ws)
    })
    const pullMock = vi.fn(() => pullDeferred.promise)

    const gitApi = createTestGitApi({
      status: statusMock,
      init: initMock,
      pull: pullMock,
      branches: vi.fn(async () => ({
        current: 'main',
        isDetached: false,
        branches: [{ name: 'main', current: true, upstream: 'origin/main' }]
      }))
    })
    const refreshTree = vi.fn(async () => undefined)
    const buffers = createStubBuffers()

    const session = new GitSession({
      gitApi,
      buffers,
      diffTabs: createStubDiffTabs(),
      confirm: createStubConfirm(),
      refreshTree,
      workspaceRootPath: 'C:/repo-a'
    })

    // Switch to repo-b before repo-a status resolves -> stale repo-a response ignored
    session.setWorkspaceRootPath('C:/repo-b')
    await flushAsync()
    expect(session.getSnapshot().panelState.status?.isRepo).toBe(false)

    firstStatus.resolve(makeStatus('stale-a', 9, 'C:/repo-a'))
    await flushAsync()
    expect(session.getSnapshot().panelState.status?.isRepo).toBe(false)
    expect(session.getSnapshot().panelState.workspaceRootPath).toBe('C:/repo-b')

    // Initialize non-repo workspace
    await session.actions.initRepo()
    expect(initMock).toHaveBeenCalledWith('C:/repo-b')
    expect(session.getSnapshot().panelState.status?.isRepo).toBe(true)
    expect(session.getSnapshot().panelState.branchList?.current).toBe('main')

    // Start Pull (mutating lock active) -> concurrent refreshStatus must be skipped
    const pullPromise = session.actions.pull()
    await flushAsync()
    expect(session.getSnapshot().isMutating).toBe(true)
    expect(session.getSnapshot().panelState.pendingAction).toBe('Pull')

    const statusCallsBeforeWatcher = statusMock.mock.calls.length
    await session.actions.refreshStatus()
    expect(statusMock.mock.calls.length).toBe(statusCallsBeforeWatcher)

    pullDeferred.resolve(makeStatus('feature', 2, 'C:/repo-b'))
    await pullPromise
    expect(session.getSnapshot().isMutating).toBe(false)
    expect(session.getSnapshot().panelState.pendingAction).toBeNull()
    expect(session.getSnapshot().panelState.status?.branch).toBe('feature')
    expect(refreshTree).toHaveBeenCalledTimes(1)
    expect(buffers.reconcileWithDisk).toHaveBeenCalledTimes(1)

    session.dispose()
  })

  it('manages Graph scope switching, paginated deduplication, and inline commit/stash single-expand detail with stale drop and prune', async () => {
    const commit1 = makeCommit('1111111111111111111111111111111111111111')
    const commit2 = makeCommit('2222222222222222222222222222222222222222')
    const commit3 = makeCommit('3333333333333333333333333333333333333333')
    const stash0: GitStashEntry = {
      ref: 'stash@{0}',
      hash: 'aaaa000000000000000000000000000000000000',
      branch: 'main',
      message: 'first stash',
      createdAt: '2026-11-20T10:00:00Z'
    }
    const stash1: GitStashEntry = {
      ref: 'stash@{1}',
      hash: 'bbbb000000000000000000000000000000000000',
      branch: 'main',
      message: 'second stash',
      createdAt: '2026-11-20T09:00:00Z'
    }
    const delayedCommitDetail = createDeferred<GitCommitDetail>()
    const delayedStashDetail = createDeferred<GitStashDetail>()

    let currentStashes: GitStashEntry[] = [stash0, stash1]
    let failStash1Detail = true

    const gitApi = createTestGitApi({
      log: vi.fn(async (_ws, options) => {
        if (options?.scope === 'current') {
          if ((options.skip ?? 0) === 0) {
            return { commits: [commit1], hasMore: true }
          }
          // Include overlapping commit1 to verify deduplication
          return { commits: [commit1, commit3], hasMore: false }
        }
        return { commits: [commit1, commit2], hasMore: false }
      }),
      commitDetail: vi.fn((_ws, hash) =>
        hash === commit1.hash ? delayedCommitDetail.promise : Promise.resolve(makeCommitDetail(hash))
      ),
      stashList: vi.fn(async () => currentStashes),
      stashDetail: vi.fn(async (_ws, stashRef) => {
        if (stashRef === stash0.ref) {
          return delayedStashDetail.promise
        }
        if (failStash1Detail) {
          throw new Error('Stash 상세 조회 실패')
        }
        return { ...stash1, files: [{ path: 'notes.md', status: 'M' as const }] }
      })
    })

    const session = new GitSession({
      gitApi,
      buffers: createStubBuffers(),
      diffTabs: createStubDiffTabs(),
      confirm: createStubConfirm(),
      refreshTree: vi.fn(async () => undefined),
      workspaceRootPath: 'C:/wiki'
    })
    await flushAsync()

    expect(session.getSnapshot().panelState.graphState.commits.map((c) => c.hash)).toEqual([
      commit1.hash,
      commit2.hash
    ])
    expect(session.getSnapshot().panelState.stashes).toEqual([stash0, stash1])

    // Switch scope to 'current' & paginate with dedupe
    await session.actions.changeLogScope('current')
    expect(session.getSnapshot().panelState.graphState.scope).toBe('current')
    expect(session.getSnapshot().panelState.graphState.hasMore).toBe(true)

    await session.actions.loadMoreCommits()
    expect(session.getSnapshot().panelState.graphState.commits.map((c) => c.hash)).toEqual([
      commit1.hash,
      commit3.hash
    ])
    expect(session.getSnapshot().panelState.graphState.hasMore).toBe(false)

    // Inline commit detail: stale first response ignored when switching to commit3, then click commit3 again collapses
    const pCommit1 = session.actions.toggleCommitDetail(commit1.hash)
    await session.actions.toggleCommitDetail(commit3.hash)
    expect(session.getSnapshot().panelState.graphState.commitDetail).toEqual({
      status: 'loaded',
      selectedHash: commit3.hash,
      detail: makeCommitDetail(commit3.hash)
    })

    delayedCommitDetail.resolve(makeCommitDetail(commit1.hash))
    await pCommit1
    expect(session.getSnapshot().panelState.graphState.commitDetail.status).toBe('loaded')
    expect(session.getSnapshot().panelState.graphState.commitDetail).toMatchObject({
      selectedHash: commit3.hash
    })

    await session.actions.toggleCommitDetail(commit3.hash)
    expect(session.getSnapshot().panelState.graphState.commitDetail).toEqual({ status: 'idle' })

    // Inline stash detail: stale drop, error state, loaded, then pruned when entry disappears on refresh
    const pStash0 = session.actions.toggleStashDetail(stash0)
    await session.actions.toggleStashDetail(stash1)
    expect(session.getSnapshot().panelState.stashDetail).toEqual({
      status: 'error',
      selectedHash: stash1.hash,
      errorMessage: 'Stash 상세 조회 실패'
    })
    delayedStashDetail.resolve({ ...stash0, files: [] })
    await pStash0
    expect(session.getSnapshot().panelState.stashDetail).toMatchObject({
      status: 'error',
      selectedHash: stash1.hash
    })

    // Collapse error & reload cleanly
    await session.actions.toggleStashDetail(stash1)
    expect(session.getSnapshot().panelState.stashDetail).toEqual({ status: 'idle' })

    failStash1Detail = false
    await session.actions.toggleStashDetail(stash1)
    expect(session.getSnapshot().panelState.stashDetail.status).toBe('loaded')

    // Prune stash1 when refresh removes it
    currentStashes = [stash0]
    await session.actions.refreshStatus()
    expect(session.getSnapshot().panelState.stashDetail).toEqual({ status: 'idle' })

    session.dispose()
  })

  it('handles stage/unstage, commit auto-stage confirm, Commit & Push / Sync compound flows, and fetch vs checkout/sync dirty guards', async () => {
    const baseStatus = makeStatus('main', 0)
    const unstagedOnly: GitStatus = {
      ...baseStatus,
      unstaged: [{ path: 'note.md', status: 'M' }]
    }
    const stagedStatus: GitStatus = {
      ...baseStatus,
      staged: [{ path: 'note.md', status: 'M' }]
    }
    const committedStatus: GitStatus = makeStatus('main', 1)
    const syncedStatus: GitStatus = makeStatus('main', 0)

    let phase: 'unstaged' | 'staged' | 'committed' = 'unstaged'
    const callOrder: string[] = []
    let failPush = false
    let syncProceed = false

    const stageMock = vi.fn(async () => stagedStatus)
    const unstageMock = vi.fn(async () => unstagedOnly)
    const stageAllMock = vi.fn(async () => {
      callOrder.push('stageAll')
      phase = 'staged'
      return stagedStatus
    })
    const commitMock = vi.fn(async () => {
      callOrder.push('commit')
      phase = 'committed'
      return committedStatus
    })
    const pushMock = vi.fn(async () => {
      callOrder.push('push')
      if (failPush) {
        throw new Error('Push rejected')
      }
      return syncedStatus
    })
    const syncMock = vi.fn(async () => {
      callOrder.push('sync')
      return { status: syncedStatus, pulled: true, pushed: true, summary: 'done' }
    })
    const fetchMock = vi.fn(async () => ({ ...stagedStatus, behind: 2 }))
    const checkoutMock = vi.fn(async (_ws: string, branch: string) => makeStatus(branch))

    const gitApi = createTestGitApi({
      status: vi.fn(async () =>
        phase === 'unstaged' ? unstagedOnly : phase === 'staged' ? stagedStatus : committedStatus
      ),
      stage: stageMock,
      unstage: unstageMock,
      stageAll: stageAllMock,
      commit: commitMock,
      push: pushMock,
      sync: syncMock,
      fetch: fetchMock,
      checkout: checkoutMock,
      log: vi.fn(async () => ({
        commits: phase === 'committed' ? [makeCommit('abc1111')] : [],
        hasMore: false
      }))
    })

    let confirmActionApproved = false
    const confirmAction = vi.fn(async () => confirmActionApproved)
    const confirmUnsavedChanges = vi.fn(async () => syncProceed)
    const buffers = createStubBuffers({
      getDirtySummary: vi.fn(() => 'note.md'),
      reconcileWithDisk: vi.fn(async () => ['외부 충돌 경고'])
    })
    const refreshTree = vi.fn(async () => undefined)

    const session = new GitSession({
      gitApi,
      buffers,
      diffTabs: createStubDiffTabs(),
      confirm: { confirmAction, confirmUnsavedChanges, isDialogOpen: () => false },
      refreshTree,
      workspaceRootPath: 'C:/wiki'
    })
    await flushAsync()

    // 1. stageFile / unstageFile (origPath forwarding) skip dirty confirm & tree refresh
    await session.actions.stageFile?.('note.md')
    expect(stageMock).toHaveBeenCalledWith('C:/wiki', ['note.md'])
    await session.actions.unstageFile?.('new.md', 'old.md')
    expect(unstageMock).toHaveBeenCalledWith('C:/wiki', ['new.md', 'old.md'])
    expect(confirmUnsavedChanges).not.toHaveBeenCalled()
    expect(refreshTree).not.toHaveBeenCalled()

    // 2. fetch skips dirty confirm & tree refresh
    await session.actions.fetch?.()
    expect(fetchMock).toHaveBeenCalledWith('C:/wiki')
    expect(confirmUnsavedChanges).not.toHaveBeenCalled()
    expect(session.getSnapshot().panelState.status?.behind).toBe(2)

    // 3. Auto-stage commit cancel aborts cleanly
    phase = 'unstaged'
    await session.actions.refreshStatus()
    await expect(session.actions.commit?.('feat: blocked', 'commit')).resolves.toBe(false)
    expect(confirmAction).toHaveBeenCalledWith({
      title: '자동 Stage 후 커밋',
      message: '스테이지된 변경 사항이 없습니다. 모든 변경 사항을 자동으로 Stage하고 커밋할까요?',
      confirmLabel: 'Stage 후 커밋'
    })
    expect(stageAllMock).not.toHaveBeenCalled()
    expect(commitMock).not.toHaveBeenCalled()

    // 4. Approved auto-stage Commit & Sync where Sync dirty confirm is canceled -> commit returns true, graph updates, Sync error shown
    confirmActionApproved = true
    syncProceed = false
    await expect(session.actions.commit?.('feat: commit ok sync cancel', 'commit-sync')).resolves.toBe(
      true
    )
    expect(callOrder).toEqual(['stageAll', 'commit'])
    expect(syncMock).not.toHaveBeenCalled()
    expect(session.getSnapshot().panelState.errorMessage).toMatch(/Sync/)
    expect(session.getSnapshot().panelState.graphState.commits.map((c) => c.hash)).toEqual(['abc1111'])

    // 5. Commit & Push where Push fails -> commit returns true, Push error surfaced
    phase = 'staged'
    failPush = true
    await session.actions.refreshStatus()
    await expect(session.actions.commit?.('feat: push fails', 'commit-push')).resolves.toBe(true)
    expect(session.getSnapshot().panelState.errorMessage).toBe('Push rejected')

    // 6. checkoutBranch runs dirty confirm (full workspace), tree refresh, and surfaces reconcile warnings
    syncProceed = true
    await session.actions.checkoutBranch?.('docs-v2')
    expect(buffers.getDirtySummary).toHaveBeenLastCalledWith(undefined)
    expect(checkoutMock).toHaveBeenCalledWith('C:/wiki', 'docs-v2')
    expect(refreshTree).toHaveBeenCalledTimes(1)
    expect(session.getSnapshot().panelState.errorMessage).toBe('외부 충돌 경고')

    session.dispose()
  })

  it('encapsulates subfolder repo path resolution, discard brackets, danger confirms, stash create/restore/drop/clear, and finally bracket cleanup', async () => {
    const repoRoot = 'C:/repo'
    const workspaceRoot = 'C:/repo/wiki'
    const initialStatus: GitStatus = {
      ...makeStatus('main', 0, repoRoot),
      staged: [{ path: 'wiki/staged.md', status: 'M' }],
      unstaged: [
        { path: 'wiki/notes.md', status: 'M' },
        { path: 'outside/ext.md', status: 'M' }
      ],
      untracked: [{ path: 'wiki/draft.md', status: '?' }]
    }
    const afterDiscardAllStatus: GitStatus = {
      ...makeStatus('main', 0, repoRoot),
      staged: [{ path: 'wiki/staged.md', status: 'M' }]
    }
    const stash0: GitStashEntry = {
      ref: 'stash@{0}',
      hash: '1111111111111111111111111111111111111111',
      branch: 'main',
      message: 'wip',
      createdAt: '2026-11-20T12:00:00Z'
    }

    let currentStatus = initialStatus
    let currentStashes: GitStashEntry[] = []
    const prepareDeferred = createDeferred<void>()

    const discardMock = vi.fn(async () => ({
      ...currentStatus,
      unstaged: currentStatus.unstaged.filter((i) => i.path !== 'wiki/notes.md')
    }))
    const discardAllMock = vi.fn(async () => afterDiscardAllStatus)
    const stashCreateMock = vi.fn(async (_ws: string, opts: GitStashCreateOptions) => {
      currentStashes = [stash0]
      return {
        ...makeStatus('main', 0, repoRoot),
        staged: opts.scope === 'all' ? [] : initialStatus.staged,
        unstaged: [],
        untracked: opts.includeUntracked === false ? initialStatus.untracked : []
      }
    })
    const stashPopMock = vi.fn(async () => {
      throw new Error('병합 충돌(Conflict)이 발생했습니다.')
    })
    const stashDropMock = vi.fn(async () => {
      currentStashes = []
      return currentStashes
    })
    const stashClearMock = vi.fn(async () => {
      currentStashes = []
      return currentStashes
    })

    let dangerApproved = false
    const confirmAction = vi.fn(async () => dangerApproved)
    const confirmUnsavedChanges = vi.fn(async () => true)
    const getDirtySummary = vi.fn((paths?: readonly string[]) =>
      paths && paths.length > 0 ? paths.join(',') : null
    )
    const saveDirtyBuffers = vi.fn(async () => true)
    const prepareDiscardPaths = vi.fn(async (): Promise<void> => {})
    const finishDiscardPaths = vi.fn(async (): Promise<void> => {})
    const diffTabs = createStubDiffTabs()
    const refreshTree = vi.fn(async () => undefined)

    const session = new GitSession({
      gitApi: createTestGitApi({
        status: vi.fn(async () => currentStatus),
        discard: discardMock,
        discardAll: discardAllMock,
        stashList: vi.fn(async () => currentStashes),
        stashCreate: stashCreateMock,
        stashPop: stashPopMock,
        stashDrop: stashDropMock,
        stashClear: stashClearMock
      }),
      buffers: createStubBuffers({
        getDirtySummary,
        saveDirtyBuffers,
        prepareDiscardPaths,
        finishDiscardPaths
      }),
      diffTabs,
      confirm: { confirmAction, confirmUnsavedChanges, isDialogOpen: () => false },
      refreshTree,
      workspaceRootPath: workspaceRoot
    })
    await flushAsync()

    // 1. discardFile('outside/ext.md') skips buffer dirty prompt & discard bracket (outside workspace)
    await session.actions.discardFile?.('outside/ext.md')
    expect(getDirtySummary).toHaveBeenLastCalledWith([])
    expect(prepareDiscardPaths).not.toHaveBeenCalled()
    expect(finishDiscardPaths).not.toHaveBeenCalled()
    expect(diffTabs.closeUnstagedDiffTabsForPaths).toHaveBeenCalledWith(['outside/ext.md'])

    // 2. discardFile('wiki/notes.md') scopes dirty prompt & discard bracket to C:\repo\wiki\notes.md
    await session.actions.discardFile?.('wiki/notes.md')
    expect(getDirtySummary).toHaveBeenLastCalledWith(['C:/repo/wiki/notes.md'])
    expect(prepareDiscardPaths).toHaveBeenLastCalledWith(['C:/repo/wiki/notes.md'])
    expect(finishDiscardPaths).toHaveBeenLastCalledWith(['C:/repo/wiki/notes.md'], true)
    expect(diffTabs.closeUnstagedDiffTabsForPaths).toHaveBeenLastCalledWith(['wiki/notes.md'])

    // 3. discardAll: canceled danger confirm aborts cleanly; approved runs danger -> scoped dirty prompt -> bracket -> closes all unstaged diffs
    currentStatus = initialStatus
    await session.actions.refreshStatus()
    await expect(session.actions.discardAll?.()).resolves.toBe(false)
    expect(confirmAction).toHaveBeenLastCalledWith(
      expect.objectContaining({
        title: '전체 변경 사항 롤백',
        confirmLabel: '전체 롤백',
        confirmTone: 'danger'
      })
    )
    expect(discardAllMock).not.toHaveBeenCalled()

    dangerApproved = true
    await expect(session.actions.discardAll?.()).resolves.toBe(true)
    expect(getDirtySummary).toHaveBeenLastCalledWith([
      'C:/repo/wiki/notes.md',
      'C:/repo/wiki/draft.md'
    ])
    expect(prepareDiscardPaths).toHaveBeenLastCalledWith([
      'C:/repo/wiki/notes.md',
      'C:/repo/wiki/draft.md'
    ])
    expect(finishDiscardPaths).toHaveBeenLastCalledWith(
      ['C:/repo/wiki/notes.md', 'C:/repo/wiki/draft.md'],
      true
    )
    expect(diffTabs.closeAllUnstagedDiffTabs).toHaveBeenCalledTimes(1)

    // 4. Stash create via submitStashDialog (scope='all', includeUntracked=false) excludes untracked draft.md and closes staged diffs
    currentStatus = initialStatus
    await session.actions.refreshStatus()
    await expect(
      session.actions.submitStashDialog({
        scope: 'all',
        message: 'checkpoint',
        includeUntracked: false
      })
    ).resolves.toBe(true)
    expect(getDirtySummary).toHaveBeenLastCalledWith(['C:/repo/wiki/staged.md', 'C:/repo/wiki/notes.md'])
    expect(diffTabs.closeStagedDiffTabsExcept).toHaveBeenCalledWith(new Set())
    expect(session.getSnapshot().panelState.stashes).toEqual([stash0])

    // 5. stashPop failure preserves conflict error and refreshes tree/buffers
    await expect(session.actions.stashPop?.('stash@{0}')).resolves.toBe(false)
    expect(session.getSnapshot().panelState.errorMessage).toMatch(/충돌/)

    // 6. stashDrop & stashClear require danger confirm and bypass dirty prompt / discard bracket
    const confirmUnsavedCountBeforeDrop = confirmUnsavedChanges.mock.calls.length
    dangerApproved = false
    await expect(session.actions.stashDrop?.('stash@{0}')).resolves.toBe(false)
    expect(stashDropMock).not.toHaveBeenCalled()

    dangerApproved = true
    await expect(session.actions.stashDrop?.('stash@{0}')).resolves.toBe(true)
    expect(stashDropMock).toHaveBeenCalledWith(workspaceRoot, 'stash@{0}')
    expect(confirmAction).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: 'Stash 삭제', confirmLabel: 'Drop', confirmTone: 'danger' })
    )
    expect(confirmUnsavedChanges).toHaveBeenCalledTimes(confirmUnsavedCountBeforeDrop)

    // Re-seed stash & test stashClear
    currentStashes = [stash0]
    await session.actions.refreshStatus()
    await expect(session.actions.stashClear?.()).resolves.toBe(true)
    expect(stashClearMock).toHaveBeenCalledWith(workspaceRoot)
    expect(confirmAction).toHaveBeenLastCalledWith(
      expect.objectContaining({
        title: '모든 Stash 삭제',
        confirmLabel: 'Clear All',
        confirmTone: 'danger'
      })
    )

    // 7. Workspace switch while prepareDiscardPaths is awaiting STILL runs finishDiscardPaths(..., false) in finally
    currentStatus = initialStatus
    await session.actions.refreshStatus()
    prepareDiscardPaths.mockImplementationOnce(() => prepareDeferred.promise)
    const pendingDiscard = session.actions.discardFile?.('wiki/notes.md')
    await flushAsync()
    session.setWorkspaceRootPath(null)
    prepareDeferred.resolve()
    await pendingDiscard
    expect(finishDiscardPaths).toHaveBeenLastCalledWith(['C:/repo/wiki/notes.md'], false)

    session.dispose()
  })

  it('coordinates Diff tab opening, invalidation signals, pruning on discard/stash, and stash ref renumbering', async () => {
    const tabStore = new PaneTabStore()
    // Seed a document tab so moving Diff tabs to secondary pane works cleanly
    tabStore.openTab('c:/wiki/keep.md')

    const stash0: GitStashEntry = {
      ref: 'stash@{0}',
      hash: '1111111111111111111111111111111111111111',
      branch: 'main',
      message: 'first',
      createdAt: '2026-11-20T10:00:00Z'
    }
    const stash1: GitStashEntry = {
      ref: 'stash@{1}',
      hash: '2222222222222222222222222222222222222222',
      branch: 'main',
      message: 'second',
      createdAt: '2026-11-20T09:00:00Z'
    }

    let currentStashes: GitStashEntry[] = [stash0, stash1]
    let currentStatus: GitStatus = {
      ...makeStatus('main', 0, 'C:/wiki'),
      staged: [{ path: 'staged.md', status: 'M' }],
      unstaged: [{ path: 'notes.md', status: 'M' }],
      untracked: [{ path: 'draft.md', status: '?' }]
    }
    const onWorkingTreeInvalidated = vi.fn()
    const onStashesPruned = vi.fn()

    const session = new GitSession({
      gitApi: createTestGitApi({
        status: vi.fn(async () => currentStatus),
        stashList: vi.fn(async () => currentStashes),
        stage: vi.fn(async (_ws, paths) => {
          currentStatus = {
            ...currentStatus,
            staged: [...currentStatus.staged, { path: paths[0], status: 'A' }],
            untracked: []
          }
          return currentStatus
        }),
        discard: vi.fn(async () => {
          currentStatus = { ...currentStatus, unstaged: [] }
          return currentStatus
        }),
        stashDrop: vi.fn(async (_ws, ref) => {
          currentStashes = currentStashes
            .filter((s) => s.ref !== ref)
            .map((s, idx) => ({ ...s, ref: `stash@{${idx}}` }))
          return currentStashes
        })
      }),
      buffers: createStubBuffers(),
      diffTabs: createPaneTabDiffAdapter(tabStore, {
        onWorkingTreeInvalidated,
        onStashesPruned
      }),
      confirm: createStubConfirm(),
      refreshTree: vi.fn(async () => undefined),
      workspaceRootPath: 'C:/wiki'
    })
    await flushAsync()

    // 1. Stage emits working-tree invalidation with latest status
    onWorkingTreeInvalidated.mockClear()
    await session.actions.stageFile?.('draft.md')
    await flushAsync()
    expect(onWorkingTreeInvalidated).toHaveBeenCalledWith(
      expect.objectContaining({
        staged: [
          { path: 'staged.md', status: 'M' },
          { path: 'draft.md', status: 'A' }
        ],
        untracked: []
      })
    )

    // 2. Open notes.md unstaged Diff in primary and duplicate to secondary; discardFile closes both
    const notesReq: GitDiffRequest = { kind: 'unstaged', path: 'notes.md', status: 'M' }
    session.actions.openFileDiff?.(notesReq)
    const primaryDiffTab = tabStore.getActiveTab('primary')!
    tabStore.duplicateTabToOtherPane('primary', primaryDiffTab.id)
    expect(tabStore.getSnapshot().splitMode).toBe('horizontal')

    await session.actions.discardFile?.('notes.md')
    await flushAsync()
    expect(tabStore.getSnapshot().splitMode).toBe('single')
    expect(tabStore.listOpenDiffRequests()).toEqual([])

    // 3. Open stash@{0} and stash@{1} Diff tabs -> drop stash@{0} closes stash0 tab, prunes hash, and renumbers stash1 -> stash@{0}
    const stash0Req: GitDiffRequest = {
      kind: 'stash',
      stashRef: stash0.ref,
      stashHash: stash0.hash,
      path: 'a.md',
      status: 'M'
    }
    const stash1Req: GitDiffRequest = {
      kind: 'stash',
      stashRef: stash1.ref,
      stashHash: stash1.hash,
      path: 'b.md',
      status: 'M'
    }
    session.actions.openFileDiff?.(stash0Req)
    const stash0Tab = tabStore.getActiveTab('primary')!
    tabStore.moveTab('primary', 'secondary', stash0Tab.id)
    tabStore.focusPane('primary')
    session.actions.openFileDiff?.(stash1Req)

    onStashesPruned.mockClear()
    await session.actions.stashDrop?.('stash@{0}')
    await flushAsync()
    expect(onStashesPruned).toHaveBeenCalledWith(new Set([stash1.hash]))
    const survivingStashTab = tabStore
      .getSnapshot()
      .panes.primary.tabs.find((t) => t.kind === 'diff')
    expect(
      survivingStashTab?.kind === 'diff' &&
        survivingStashTab.diff.request.kind === 'stash' &&
        survivingStashTab.diff.request.stashRef
    ).toBe('stash@{0}')

    session.dispose()
  })

  it('owns session UI state (accordion split via shared accordionSplit, changes view/tree collapses, stash dialog lifecycle, auto-expand, and repo file opening)', async () => {
    const repoRoot = 'C:/repo'
    const workspaceRoot = 'C:/repo/wiki'
    const dirtyStatus: GitStatus = {
      ...makeStatus('main', 0, repoRoot),
      unstaged: [{ path: 'wiki/a/b/note.md', status: 'M' }]
    }
    const cleanStatus = makeStatus('main', 0, repoRoot)

    let currentStatus = cleanStatus
    let confirmDirty = false
    let failStash = false
    const openWorkspaceFile = vi.fn()

    const session = new GitSession({
      gitApi: createTestGitApi({
        status: vi.fn(async () => currentStatus),
        stashCreate: vi.fn(async () => {
          if (failStash) throw new Error('stash failed')
          return cleanStatus
        })
      }),
      buffers: createStubBuffers({
        getDirtySummary: vi.fn(() => 'note.md'),
        openWorkspaceFile
      }),
      diffTabs: createStubDiffTabs(),
      confirm: createStubConfirm({
        confirmUnsavedChanges: vi.fn(async () => confirmDirty)
      }),
      refreshTree: vi.fn(async () => undefined),
      workspaceRootPath: workspaceRoot
    })
    await flushAsync()

    // 1. Default split & changesView state + computeGitSectionLayout for all collapse modes
    expect(session.getSnapshot().panelState.splitState).toEqual({
      isChangesCollapsed: false,
      isStashesCollapsed: true,
      isGraphCollapsed: false,
      changesHeightRatio: 0.5
    })
    expect(computeGitSectionLayout(session.getSnapshot().panelState.splitState)).toEqual({
      showChangesBody: true,
      showStashesBody: false,
      showGraphBody: true,
      showResizer: true,
      changesFlexRatio: 0.5,
      stashesFlexRatio: null,
      stashesBodyMode: 'hidden',
      graphFlexRatio: 0.5
    })

    session.actions.resizeChangesRatio?.(0.95)
    expect(session.getSnapshot().panelState.splitState.changesHeightRatio).toBe(0.8)
    session.actions.resizeChangesRatio?.(Number.NaN)
    expect(session.getSnapshot().panelState.splitState.changesHeightRatio).toBe(0.5)
    session.actions.resizeChangesRatio?.(0.65)
    expect(session.getSnapshot().panelState.splitState.changesHeightRatio).toBe(0.65)

    // Toggle Stashes expanded while Changes/Graph collapsed -> 'fill' mode
    session.actions.toggleChangesCollapsed?.()
    session.actions.toggleGraphCollapsed?.()
    session.actions.toggleStashesCollapsed?.()
    expect(computeGitSectionLayout(session.getSnapshot().panelState.splitState)).toEqual({
      showChangesBody: false,
      showStashesBody: true,
      showGraphBody: false,
      showResizer: false,
      changesFlexRatio: null,
      stashesFlexRatio: 1,
      stashesBodyMode: 'fill',
      graphFlexRatio: null
    })

    // 2. Changes view mode, subgroup collapses, and compressed tree folder collapses
    session.actions.toggleChangesViewMode?.()
    session.actions.toggleChangesGroupCollapsed?.('staged')
    session.actions.toggleChangesGroupCollapsed?.('changes')
    session.actions.toggleChangesTreeDirCollapsed?.('changes:wiki/a/b')
    expect(session.getSnapshot().panelState.changesViewState).toEqual({
      viewMode: 'tree',
      isStagedCollapsed: true,
      isChangesCollapsed: true,
      collapsedTreeDirs: new Set(['changes:wiki/a/b'])
    })

    // 3. Stash dialog blocked when clean; opens when dirty; cancel/failure do NOT auto-expand Stashes; success auto-expands
    session.actions.openStashDialog?.('unstaged')
    expect(session.getSnapshot().panelState.stashDialogScope).toBeNull()

    currentStatus = dirtyStatus
    await session.actions.refreshStatus()
    session.actions.toggleStashesCollapsed?.() // collapse Stashes back to true
    expect(session.getSnapshot().panelState.splitState.isStashesCollapsed).toBe(true)

    session.actions.openStashDialog?.('all')
    expect(session.getSnapshot().panelState.stashDialogScope).toBe('all')
    session.actions.closeStashDialog?.()
    expect(session.getSnapshot().panelState.stashDialogScope).toBeNull()

    // Submit while dirty confirm canceled -> closes dialog, does NOT auto-expand Stashes
    session.actions.openStashDialog?.('unstaged')
    confirmDirty = false
    await expect(
      session.actions.submitStashDialog?.({ scope: 'unstaged', includeUntracked: true })
    ).resolves.toBe(false)
    expect(session.getSnapshot().panelState.stashDialogScope).toBeNull()
    expect(session.getSnapshot().panelState.splitState.isStashesCollapsed).toBe(true)

    // Submit when stashCreate succeeds -> auto-expands Stashes
    confirmDirty = true
    failStash = false
    await expect(
      session.actions.submitStashDialog?.({ scope: 'unstaged', includeUntracked: true })
    ).resolves.toBe(true)
    expect(session.getSnapshot().panelState.splitState.isStashesCollapsed).toBe(false)

    // 4. openWorkspaceFile resolves repo-relative path within workspace and ignores outside-workspace paths
    session.actions.openWorkspaceFile?.('wiki/a/b/note.md')
    expect(openWorkspaceFile).toHaveBeenCalledTimes(1)
    expect(openWorkspaceFile).toHaveBeenCalledWith('C:/repo/wiki/a/b/note.md', 'note.md')
    session.actions.openWorkspaceFile?.('outside/secret.md')
    expect(openWorkspaceFile).toHaveBeenCalledTimes(1)

    // 5. Workspace switch resets Stashes collapsed & collapsedTreeDirs while preserving viewMode, subgroup collapses, and changesHeightRatio
    session.setWorkspaceRootPath('C:/repo/other')
    const afterSwitch = session.getSnapshot().panelState
    expect(afterSwitch.splitState.isStashesCollapsed).toBe(true)
    expect(afterSwitch.splitState.changesHeightRatio).toBe(0.65)
    expect(afterSwitch.changesViewState).toEqual({
      viewMode: 'tree',
      isStagedCollapsed: true,
      isChangesCollapsed: true,
      collapsedTreeDirs: new Set()
    })

    session.dispose()
  })

  it('computes 3-tier Git section layout modes (hidden, compact, fill, all collapsed) consistently with accordionSplit', () => {
    expect(
      computeGitSectionLayout({
        isChangesCollapsed: false,
        isStashesCollapsed: false,
        isGraphCollapsed: true,
        changesHeightRatio: 0.7
      })
    ).toEqual({
      showChangesBody: true,
      showStashesBody: true,
      showGraphBody: false,
      showResizer: false,
      changesFlexRatio: 1,
      stashesFlexRatio: null,
      stashesBodyMode: 'compact',
      graphFlexRatio: null
    })

    expect(
      computeGitSectionLayout({
        isChangesCollapsed: false,
        isStashesCollapsed: false,
        isGraphCollapsed: false,
        changesHeightRatio: 0.6
      })
    ).toEqual({
      showChangesBody: true,
      showStashesBody: true,
      showGraphBody: true,
      showResizer: true,
      changesFlexRatio: 0.6,
      stashesFlexRatio: null,
      stashesBodyMode: 'compact',
      graphFlexRatio: 0.4
    })

    expect(
      computeGitSectionLayout({
        isChangesCollapsed: true,
        isStashesCollapsed: true,
        isGraphCollapsed: true,
        changesHeightRatio: 0.5
      })
    ).toEqual({
      showChangesBody: false,
      showStashesBody: false,
      showGraphBody: false,
      showResizer: false,
      changesFlexRatio: null,
      stashesFlexRatio: null,
      stashesBodyMode: 'hidden',
      graphFlexRatio: null
    })
  })

  it('resets stranded loading states and mutation locks across dispose() -> start() restarts (StrictMode parity)', async () => {
    const tabStore = new PaneTabStore()
    let resolvePendingDiscard!: (value: GitStatus) => void
    const discardMock = vi.fn<WikiGitApi['discard']>(
      () =>
        new Promise<GitStatus>((resolve) => {
          resolvePendingDiscard = resolve
        })
    )

    const session = new GitSession({
      gitApi: createTestGitApi({
        status: vi.fn(async () => makeStatus('main', 0, 'C:/repo')),
        discard: discardMock
      }),
      buffers: createStubBuffers(),
      diffTabs: createPaneTabDiffAdapter(tabStore),
      confirm: createStubConfirm(),
      refreshTree: vi.fn(async (): Promise<void> => undefined),
      workspaceRootPath: 'C:/repo'
    })
    await flushAsync()

    // Start an in-flight mutation, then dispose mid-flight
    const discardPromise = session.actions.discardFile('note.md')
    await flushAsync()
    expect(session.getSnapshot().isMutating).toBe(true)
    expect(session.getSnapshot().panelState.pendingAction).toBe('변경 사항 롤백')

    session.dispose()

    // Disposed snapshot must not strand active mutation locks
    expect(session.getSnapshot().isMutating).toBe(false)
    expect(session.getSnapshot().panelState.pendingAction).toBeNull()

    const stopRestart = session.start()
    await flushAsync()

    resolvePendingDiscard(makeStatus('main', 0, 'C:/repo'))
    await discardPromise
    await flushAsync()

    expect(session.getSnapshot().isMutating).toBe(false)

    stopRestart()
  })

  it('aborts failure recovery side effects if workspace switches while recovery status is in flight', async () => {
    const recoveryStatusDeferred = createDeferred<GitStatus>()
    const statusMock = vi
      .fn<WikiGitApi['status']>()
      .mockResolvedValueOnce(makeStatus('main', 0, 'C:/repo-a'))
      .mockImplementationOnce(() => recoveryStatusDeferred.promise)
      .mockResolvedValueOnce(makeStatus('main', 0, 'C:/repo-b'))
    const pullMock = vi.fn<WikiGitApi['pull']>(async () => {
      throw new Error('pull failed')
    })
    const refreshTree = vi.fn(async (): Promise<void> => undefined)
    const reconcileWithDisk = vi.fn(async (): Promise<readonly string[]> => [])
    const diffTabs = createStubDiffTabs()

    const session = new GitSession({
      gitApi: createTestGitApi({ status: statusMock, pull: pullMock }),
      buffers: createStubBuffers({ reconcileWithDisk }),
      diffTabs,
      confirm: createStubConfirm(),
      refreshTree,
      workspaceRootPath: 'C:/repo-a'
    })
    await flushAsync()
    refreshTree.mockClear()
    reconcileWithDisk.mockClear()

    const pullPromise = session.actions.pull()
    await flushAsync()

    // Switch workspace while recoverFailedGitAction awaits statusMock for C:/repo-a
    session.setWorkspaceRootPath('C:/repo-b')
    recoveryStatusDeferred.resolve(makeStatus('stale', 0, 'C:/repo-a'))
    await pullPromise
    await flushAsync()

    expect(refreshTree).not.toHaveBeenCalled()
    expect(reconcileWithDisk).not.toHaveBeenCalled()
    expect(diffTabs.closeUnstagedDiffTabsExcept).not.toHaveBeenCalled()
    expect(session.getSnapshot().panelState.workspaceRootPath).toBe('C:/repo-b')
    expect(session.getSnapshot().panelState.status?.repoRoot).toBe('C:/repo-b')

    session.dispose()
  })

  it('runs initial autoFetch once on repo open, repeats on interval while visible, pauses when hidden, and responds immediately to config changes', async () => {
    vi.useFakeTimers()
    try {
      const autoFetchMock = vi.fn<WikiGitApi['autoFetch']>(async (ws) => ({
        status: makeStatus('main', 0, ws)
      }))
      const session = new GitSession({
        gitApi: createTestGitApi({ autoFetch: autoFetchMock }),
        buffers: createStubBuffers(),
        diffTabs: createStubDiffTabs(),
        confirm: createStubConfirm(),
        refreshTree: async () => undefined,
        workspaceRootPath: 'C:/repo'
      })
      session.setAutoFetchConfig({ enabled: true, intervalMs: 180_000 })
      await vi.advanceTimersByTimeAsync(0)

      // Initial status confirms isRepo=true -> 1 initial autoFetch
      expect(autoFetchMock).toHaveBeenCalledTimes(1)
      expect(autoFetchMock).toHaveBeenCalledWith('C:/repo')

      // Manual refreshStatus does not re-trigger initial autoFetch
      await session.actions.refreshStatus()
      await vi.advanceTimersByTimeAsync(0)
      expect(autoFetchMock).toHaveBeenCalledTimes(1)

      // Periodic execution at 180s
      await vi.advanceTimersByTimeAsync(180_000)
      expect(autoFetchMock).toHaveBeenCalledTimes(2)

      // Pause when window is hidden
      session.setWindowVisible(false)
      await vi.advanceTimersByTimeAsync(360_000)
      expect(autoFetchMock).toHaveBeenCalledTimes(2)

      // Resume when visible (and cooldown >= 60s elapsed -> immediate fetch + timer resumed)
      session.setWindowVisible(true)
      await vi.advanceTimersByTimeAsync(0)
      expect(autoFetchMock).toHaveBeenCalledTimes(3)

      // Disable via config -> cancels scheduled timer
      session.setAutoFetchConfig({ enabled: false, intervalMs: 180_000 })
      await vi.advanceTimersByTimeAsync(360_000)
      expect(autoFetchMock).toHaveBeenCalledTimes(3)

      // Re-enable with shorter interval (30s) -> immediately schedules with new interval
      session.setAutoFetchConfig({ enabled: true, intervalMs: 30_000 })
      await vi.advanceTimersByTimeAsync(30_000)
      expect(autoFetchMock).toHaveBeenCalledTimes(4)

      session.dispose()
    } finally {
      vi.useRealTimers()
    }
  })

  it('enforces focus/visibility cooldown (including manual fetch/pull/sync), skips during mutations, and discards stale autoFetch results', async () => {
    vi.useFakeTimers()
    try {
      const autoFetchDeferred = createDeferred<{ status: GitStatus }>()
      let resolveAutoFetchImmediately = true
      const autoFetchMock = vi.fn<WikiGitApi['autoFetch']>(async (ws) => {
        if (!resolveAutoFetchImmediately) {
          return autoFetchDeferred.promise
        }
        return { status: makeStatus('main', 0, ws) }
      })
      const manualFetchDeferred = createDeferred<GitStatus>()
      const manualFetchMock = vi.fn<WikiGitApi['fetch']>(() => manualFetchDeferred.promise)

      const session = new GitSession({
        gitApi: createTestGitApi({
          autoFetch: autoFetchMock,
          fetch: manualFetchMock
        }),
        buffers: createStubBuffers(),
        diffTabs: createStubDiffTabs(),
        confirm: createStubConfirm(),
        refreshTree: async () => undefined,
        workspaceRootPath: 'C:/repo-a'
      })
      session.setAutoFetchConfig({ enabled: true, intervalMs: 180_000 })
      await vi.advanceTimersByTimeAsync(0)
      expect(autoFetchMock).toHaveBeenCalledTimes(1)

      // Focus before 60s cooldown -> skipped
      await vi.advanceTimersByTimeAsync(30_000)
      session.onWindowFocus()
      await vi.advanceTimersByTimeAsync(0)
      expect(autoFetchMock).toHaveBeenCalledTimes(1)

      // Focus after 60s cooldown -> triggers immediately
      await vi.advanceTimersByTimeAsync(30_000)
      session.onWindowFocus()
      await vi.advanceTimersByTimeAsync(0)
      expect(autoFetchMock).toHaveBeenCalledTimes(2)

      // Manual fetch resets cooldown
      await vi.advanceTimersByTimeAsync(50_000)
      const manualFetchPromise = session.actions.fetch()
      expect(session.getSnapshot().isMutating).toBe(true)
      // Periodic timer fires while manual fetch is in flight -> skipped
      await vi.advanceTimersByTimeAsync(130_000)
      expect(autoFetchMock).toHaveBeenCalledTimes(2)

      manualFetchDeferred.resolve(makeStatus('main', 1, 'C:/repo-a'))
      await manualFetchPromise
      await vi.advanceTimersByTimeAsync(0)

      // Focus 20s after manual fetch (< 60s) -> skipped
      await vi.advanceTimersByTimeAsync(20_000)
      session.onWindowFocus()
      await vi.advanceTimersByTimeAsync(0)
      expect(autoFetchMock).toHaveBeenCalledTimes(2)

      // Cooldown uses min(60_000, intervalMs) when intervalMs < 60_000
      session.setAutoFetchConfig({ enabled: true, intervalMs: 30_000 })
      await vi.advanceTimersByTimeAsync(10_000) // total 30s since manual fetch
      session.onWindowFocus()
      await vi.advanceTimersByTimeAsync(0)
      expect(autoFetchMock).toHaveBeenCalledTimes(3)

      // In-flight autoFetch does NOT lock isMutating / pendingAction, and discards stale result on workspace switch
      resolveAutoFetchImmediately = false
      await vi.advanceTimersByTimeAsync(30_000)
      expect(autoFetchMock).toHaveBeenCalledTimes(4)
      expect(session.getSnapshot().isMutating).toBe(false)
      expect(session.getSnapshot().panelState.pendingAction).toBeNull()

      resolveAutoFetchImmediately = true
      session.setWorkspaceRootPath('C:/repo-b')
      autoFetchDeferred.resolve({ status: makeStatus('stale-branch', 9, 'C:/repo-a') })
      await vi.advanceTimersByTimeAsync(0)

      expect(session.getSnapshot().panelState.workspaceRootPath).toBe('C:/repo-b')
      expect(session.getSnapshot().panelState.status?.branch).toBe('main')
      expect(session.getSnapshot().panelState.status?.ahead).toBe(0)

      session.dispose()
    } finally {
      vi.useRealTimers()
    }
  })

  it('tracks autoFetchFailure with warn log without errorMessage, skips no-remote silently, and clears on retry/sync/workspace switch', async () => {
    vi.useFakeTimers()
    const warnSpy = vi.spyOn(rendererLogger, 'logRendererWarn').mockImplementation(() => undefined)
    try {
      vi.setSystemTime(new Date('2026-11-29T12:00:00.000Z'))
      let mode: 'no-remote' | 'fail' | 'ok' = 'no-remote'
      const autoFetchMock = vi.fn<WikiGitApi['autoFetch']>(async (ws) => {
        if (mode === 'no-remote') {
          return { status: makeStatus('main', 0, ws), skipped: 'no-remote' }
        }
        if (mode === 'fail') {
          throw new Error('Could not resolve host')
        }
        return { status: makeStatus('main', 0, ws) }
      })

      const session = new GitSession({
        gitApi: createTestGitApi({ autoFetch: autoFetchMock }),
        buffers: createStubBuffers(),
        diffTabs: createStubDiffTabs(),
        confirm: createStubConfirm(),
        refreshTree: async () => undefined,
        workspaceRootPath: 'C:/repo-a'
      })
      await vi.advanceTimersByTimeAsync(0)

      // no-remote skips silently
      expect(session.getSnapshot().panelState.autoFetchFailure).toBeNull()
      expect(session.getSnapshot().panelState.errorMessage).toBeNull()
      expect(warnSpy).not.toHaveBeenCalled()

      // Periodic failure sets autoFetchFailure + warn log, without errorMessage
      mode = 'fail'
      await vi.advanceTimersByTimeAsync(180_000)
      expect(session.getSnapshot().panelState.errorMessage).toBeNull()
      expect(session.getSnapshot().panelState.autoFetchFailure).toEqual({
        message: 'Could not resolve host',
        failedAt: '2026-11-29T12:03:00.000Z'
      })
      expect(warnSpy).toHaveBeenCalledTimes(1)

      // retryAutoFetch succeeds -> clears autoFetchFailure
      mode = 'ok'
      await session.actions.retryAutoFetch()
      expect(session.getSnapshot().panelState.autoFetchFailure).toBeNull()

      // Fail again, then manual pull clears autoFetchFailure
      mode = 'fail'
      await vi.advanceTimersByTimeAsync(180_000)
      expect(session.getSnapshot().panelState.autoFetchFailure).not.toBeNull()
      await session.actions.pull()
      expect(session.getSnapshot().panelState.autoFetchFailure).toBeNull()

      // Fail again, then workspace switch clears autoFetchFailure
      await vi.advanceTimersByTimeAsync(180_000)
      expect(session.getSnapshot().panelState.autoFetchFailure).not.toBeNull()
      mode = 'ok'
      session.setWorkspaceRootPath('C:/repo-b')
      await vi.advanceTimersByTimeAsync(0)
      expect(session.getSnapshot().panelState.autoFetchFailure).toBeNull()

      session.dispose()
    } finally {
      warnSpy.mockRestore()
      vi.useRealTimers()
    }
  })

})
