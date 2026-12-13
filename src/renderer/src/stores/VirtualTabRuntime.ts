import { toErrorMessage } from '@shared/errors'
import {
  type GitDiffDocumentContents,
  type GitDiffRequest,
  type GitFileDiff,
  type GitStatus
} from '@shared/git'
import type { GitBlobSnapshot, GitBlobSnapshotRequest } from '@shared/symbol'
import { isMarkdownFileName, resolveRepoFileInWorkspace } from '@shared/workspace'
import type { GitDiffContentState } from '../components/GitDiffViewer'
import type { SnapshotContentState } from '../components/SnapshotViewer'
import { formatGitDiffTabKey, getGitFileBaseName, toGitDiffRequest } from '../utils/gitFilePresentation'
import { formatGitSnapshotTabKey, type PaneId, type PaneLayoutState } from './PaneTabStore'

export const VIRTUAL_TAB_CACHE_MAX_ENTRIES = 40
export const VIRTUAL_TAB_CACHE_MAX_BYTES = 12 * 1024 * 1024

export type GitDiffContentsState =
  | { status: 'loading' }
  | { status: 'loaded'; contents: GitDiffDocumentContents }
  | { status: 'error'; errorMessage: string }

export interface VirtualTabGitAdapter {
  diff(workspaceRootPath: string, request: GitDiffRequest): Promise<GitFileDiff>
  diffContents?: (workspaceRootPath: string, request: GitDiffRequest) => Promise<GitDiffDocumentContents>
  readBlobSnapshot(
    workspaceRootPath: string,
    request: GitBlobSnapshotRequest
  ): Promise<GitBlobSnapshot>
}

export interface VirtualTabWorkspaceAdapter {
  openWorkspaceFile(
    filePath: string,
    targetPaneId?: PaneId,
    explicitName?: string
  ): Promise<unknown> | void
}

export interface VirtualTabLayoutSource {
  getLayout(): PaneLayoutState
  subscribe(listener: () => void): () => void
}

export interface VirtualTabRuntimeOptions {
  git: VirtualTabGitAdapter
  workspace: VirtualTabWorkspaceAdapter
  tabs: VirtualTabLayoutSource
  workspaceRootPath?: string | null
  repoRoot?: string | null
  maxCacheEntries?: number
  maxCacheBytes?: number
}

export interface VirtualTabRuntimeSnapshot {
  diffsByKey: Readonly<Record<string, GitDiffContentState>>
  diffContentsByKey: Readonly<Record<string, GitDiffContentsState>>
  snapshotsByKey: Readonly<Record<string, SnapshotContentState>>
}

type CachedVirtualTabValue =
  | { kind: 'diff'; diff: GitFileDiff }
  | { kind: 'diff-contents'; contents: GitDiffDocumentContents }
  | { kind: 'snapshot'; snapshot: GitBlobSnapshot }

interface CachedVirtualTabEntry {
  value: CachedVirtualTabValue
  byteSize: number
  stashHash?: string
}

interface OpenVirtualTabEntry<TRequest> {
  tabKey: string
  cacheKey: string
  request: TRequest
  workspaceRootPath?: string
}

/**
 * Returns true when a diff request targets an immutable Git object or comparison
 * (`branch-compare`, `commit`, or `stash`) whose patch can be safely cached in memory.
 */
export function isImmutableDiffKind(kind: GitDiffRequest['kind']): boolean {
  return kind === 'branch-compare' || kind === 'commit' || kind === 'stash'
}

/**
 * Returns true when a snapshot request targets an immutable Git ref (`git-ref`),
 * as opposed to the mutable staging index (`git-index`).
 */
export function isImmutableSnapshotScope(scope: GitBlobSnapshotRequest['scope']): boolean {
  return scope.kind === 'git-ref'
}

function resolveEffectiveDiffRequest(
  request: GitDiffRequest,
  status: GitStatus | null
): GitDiffRequest {
  if (
    request.kind === 'commit' ||
    request.kind === 'stash' ||
    request.kind === 'branch-compare' ||
    !status ||
    !status.isRepo
  ) {
    return request
  }

  if (request.kind === 'staged') {
    const match = status.staged.find(
      (item) => item.path === request.path && item.origPath === request.origPath
    )
    return match ? toGitDiffRequest('staged', match) : request
  }

  const untrackedMatch = status.untracked.find((item) => item.path === request.path)
  if (untrackedMatch) {
    return { kind: 'unstaged', path: untrackedMatch.path, status: '?' }
  }

  const unstagedMatch = status.unstaged.find((item) => item.path === request.path)
  if (unstagedMatch) {
    return toGitDiffRequest('unstaged', unstagedMatch)
  }

  if (request.status === '?') {
    return { kind: 'unstaged', path: request.path, status: 'M' }
  }
  return request
}

class ImmutableVirtualTabCache {
  private readonly entries = new Map<string, CachedVirtualTabEntry>()
  private totalBytesCount = 0

  constructor(
    private readonly maxEntries: number,
    private readonly maxBytes: number
  ) {}

  getDiff(cacheKey: string): GitFileDiff | undefined {
    const entry = this.get(cacheKey)
    return entry?.kind === 'diff' ? entry.diff : undefined
  }

  getDiffContents(cacheKey: string): GitDiffDocumentContents | undefined {
    const entry = this.get(cacheKey)
    return entry?.kind === 'diff-contents' ? entry.contents : undefined
  }

  getSnapshot(cacheKey: string): GitBlobSnapshot | undefined {
    const entry = this.get(cacheKey)
    return entry?.kind === 'snapshot' ? entry.snapshot : undefined
  }

  touch(cacheKey: string): void {
    const existing = this.entries.get(cacheKey)
    if (!existing) return
    this.entries.delete(cacheKey)
    this.entries.set(cacheKey, existing)
  }

  set(
    cacheKey: string,
    value: CachedVirtualTabValue,
    options: { openCacheKeys?: ReadonlySet<string>; stashHash?: string } = {}
  ): void {
    const previous = this.entries.get(cacheKey)
    if (previous) {
      this.entries.delete(cacheKey)
      this.totalBytesCount -= previous.byteSize
    }

    const byteSize =
      value.kind === 'diff'
        ? value.diff.rawPatch.length
        : value.kind === 'diff-contents'
          ? (value.contents.oldContent?.length ?? 0) + (value.contents.newContent?.length ?? 0)
          : value.snapshot.content.length
    this.entries.set(cacheKey, {
      value,
      byteSize,
      ...(options.stashHash ? { stashHash: options.stashHash } : {})
    })
    this.totalBytesCount += byteSize
    this.evictIfNeeded(cacheKey, options.openCacheKeys)
  }

  pruneStashes(activeStashHashes: ReadonlySet<string>): void {
    for (const [key, entry] of this.entries) {
      if (entry.stashHash !== undefined && !activeStashHashes.has(entry.stashHash)) {
        this.entries.delete(key)
        this.totalBytesCount -= entry.byteSize
      }
    }
  }

  clear(): void {
    this.entries.clear()
    this.totalBytesCount = 0
  }

  private get(cacheKey: string): CachedVirtualTabValue | undefined {
    const existing = this.entries.get(cacheKey)
    if (!existing) return undefined
    this.entries.delete(cacheKey)
    this.entries.set(cacheKey, existing)
    return existing.value
  }

  private evictIfNeeded(protectedKey: string, openCacheKeys?: ReadonlySet<string>): void {
    while (this.entries.size > this.maxEntries || this.totalBytesCount > this.maxBytes) {
      let evicted = false
      for (const [key, entry] of this.entries) {
        if (key === protectedKey || openCacheKeys?.has(key)) {
          continue
        }
        this.entries.delete(key)
        this.totalBytesCount -= entry.byteSize
        evicted = true
        break
      }
      if (!evicted) {
        break
      }
    }
  }
}

function diffCacheKey(tabKey: string): string {
  return `diff:${tabKey}`
}

function diffContentsCacheKey(tabKey: string): string {
  return `diff-contents:${tabKey}`
}

function snapshotCacheKey(tabKey: string): string {
  return `snapshot:${tabKey}`
}

/**
 * Shared runtime for virtual tabs (`Diff` and `Snapshot`) across main and auxiliary windows:
 * handles async hydration, unified bounded immutable LRU caching, working-tree invalidation,
 * stash pruning, and opening the target workspace file.
 */
export class VirtualTabRuntime {
  private readonly git: VirtualTabGitAdapter
  private readonly workspace: VirtualTabWorkspaceAdapter
  private readonly tabs: VirtualTabLayoutSource
  private readonly cache: ImmutableVirtualTabCache

  private readonly listeners = new Set<() => void>()
  private snapshot: VirtualTabRuntimeSnapshot = {
    diffsByKey: {},
    diffContentsByKey: {},
    snapshotsByKey: {}
  }

  private workspaceRootPath: string | null
  private repoRoot: string | null
  private active = false
  private workspaceEpoch = 0
  private unsubscribeTabs: (() => void) | null = null

  private readonly inFlightSeq = new Map<string, number>()
  private readonly pendingCacheKeys = new Set<string>()
  private openDiffKeys = new Set<string>()
  private openDiffContentsKeys = new Set<string>()
  private openSnapshotKeys = new Set<string>()
  private openCacheKeys = new Set<string>()

  constructor(options: VirtualTabRuntimeOptions) {
    this.git = options.git
    this.workspace = options.workspace
    this.tabs = options.tabs
    this.workspaceRootPath = options.workspaceRootPath ?? null
    this.repoRoot = options.repoRoot ?? null
    this.cache = new ImmutableVirtualTabCache(
      options.maxCacheEntries ?? VIRTUAL_TAB_CACHE_MAX_ENTRIES,
      options.maxCacheBytes ?? VIRTUAL_TAB_CACHE_MAX_BYTES
    )
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot = (): VirtualTabRuntimeSnapshot => this.snapshot

  start = (): (() => void) => {
    this.active = true
    if (!this.unsubscribeTabs) {
      this.unsubscribeTabs = this.tabs.subscribe(() => {
        this.syncOpenTabs()
      })
    }
    this.syncOpenTabs()
    return this.dispose
  }

  dispose = (): void => {
    this.active = false
    this.unsubscribeTabs?.()
    this.unsubscribeTabs = null
    this.workspaceEpoch += 1
    this.inFlightSeq.clear()
    this.pendingCacheKeys.clear()
    this.openDiffKeys.clear()
    this.openDiffContentsKeys.clear()
    this.openSnapshotKeys.clear()
    this.openCacheKeys.clear()
    this.cache.clear()

    const nextDiffs = stripLoadingEntries(this.snapshot.diffsByKey)
    const nextDiffContents = stripLoadingEntries(this.snapshot.diffContentsByKey)
    const nextSnapshots = stripLoadingEntries(this.snapshot.snapshotsByKey)
    if (
      nextDiffs !== this.snapshot.diffsByKey ||
      nextDiffContents !== this.snapshot.diffContentsByKey ||
      nextSnapshots !== this.snapshot.snapshotsByKey
    ) {
      this.commitSnapshot({
        diffsByKey: nextDiffs,
        diffContentsByKey: nextDiffContents,
        snapshotsByKey: nextSnapshots
      })
    }
  }

  setWorkspaceContext = (workspaceRootPath: string | null, repoRoot: string | null = null): void => {
    const rootChanged = this.workspaceRootPath !== workspaceRootPath
    this.workspaceRootPath = workspaceRootPath
    this.repoRoot = repoRoot
    if (!rootChanged) {
      return
    }
    this.workspaceEpoch += 1
    this.inFlightSeq.clear()
    this.pendingCacheKeys.clear()
    this.cache.clear()
    this.commitSnapshot({
      diffsByKey: {},
      diffContentsByKey: {},
      snapshotsByKey: {}
    })
    if (this.active) {
      this.syncOpenTabs()
    }
  }

  invalidateWorkingTree = (
    status: GitStatus | null = null,
    targetDiffRequest?: GitDiffRequest
  ): void => {
    if (!this.active) return
    const { diffEntries, diffContentsEntries, snapshotEntries } = this.collectOpenEntries(
      this.tabs.getLayout()
    )
    const targetDiffKey = targetDiffRequest ? formatGitDiffTabKey(targetDiffRequest) : null
    for (const entry of diffEntries) {
      if (targetDiffKey && entry.tabKey !== targetDiffKey) {
        continue
      }
      if ((entry.request.kind === 'staged' || entry.request.kind === 'unstaged') && entry.workspaceRootPath) {
        if (
          targetDiffKey &&
          this.pendingCacheKeys.has(entry.cacheKey) &&
          this.snapshot.diffsByKey[entry.tabKey]?.status === 'loading'
        ) {
          continue
        }
        const effectiveRequest = resolveEffectiveDiffRequest(entry.request, status)
        this.fetchDiff(entry, effectiveRequest)
      }
    }
    for (const entry of diffContentsEntries) {
      if (targetDiffKey && entry.tabKey !== targetDiffKey) {
        continue
      }
      if ((entry.request.kind === 'staged' || entry.request.kind === 'unstaged') && entry.workspaceRootPath) {
        const effectiveRequest = resolveEffectiveDiffRequest(entry.request, status)
        this.fetchDiffContents(entry, effectiveRequest)
      }
    }
    if (targetDiffKey) return
    for (const entry of snapshotEntries) {
      if (entry.request.scope.kind === 'git-index' && entry.workspaceRootPath) {
        this.fetchSnapshot(entry)
      }
    }
  }

  pruneStashes = (activeStashHashes: ReadonlySet<string>): void => {
    this.cache.pruneStashes(activeStashHashes)
  }

  resolveDiffDocumentPath = (repoRelativePath: string): string | undefined => {
    const layout = this.tabs.getLayout()
    const activePane = layout.panes[layout.activePaneId]
    const activeTab = activePane.tabs.find((t) => t.id === activePane.activeTabId)
    const tabRoot =
      (activeTab?.kind === 'diff' ? activeTab.diff.workspaceRootPath : undefined) ??
      this.collectOpenEntries(layout).diffEntries.find((entry) => Boolean(entry.workspaceRootPath))
        ?.workspaceRootPath
    const targetWorkspaceRoot = this.workspaceRootPath ?? tabRoot
    if (!targetWorkspaceRoot) return undefined

    const resolved = resolveRepoFileInWorkspace(
      this.repoRoot ?? targetWorkspaceRoot,
      targetWorkspaceRoot,
      repoRelativePath
    )
    return resolved?.path
  }

  openDiffTargetFile = (repoRelativePath: string): void => {
    const layout = this.tabs.getLayout()
    const resolvedPath = this.resolveDiffDocumentPath(repoRelativePath)
    if (!resolvedPath) return
    const targetPaneId = this.workspaceRootPath ? undefined : layout.activePaneId
    void this.workspace.openWorkspaceFile(
      resolvedPath,
      targetPaneId,
      getGitFileBaseName(resolvedPath)
    )
  }

  openSnapshotTargetFile = (repoRelativePath: string): void => {
    const layout = this.tabs.getLayout()
    const { snapshotEntries } = this.collectOpenEntries(layout)
    const matchedEntryRoot =
      snapshotEntries.find((entry) => entry.request.path === repoRelativePath)?.workspaceRootPath ??
      snapshotEntries[0]?.workspaceRootPath
    const targetRoot = this.repoRoot ?? this.workspaceRootPath ?? matchedEntryRoot
    if (!targetRoot) return
    const resolved =
      this.workspaceRootPath && this.repoRoot
        ? resolveRepoFileInWorkspace(this.repoRoot, this.workspaceRootPath, repoRelativePath)
        : null
    const filePath =
      resolved?.path ??
      `${targetRoot.replace(/[\\/]+$/, '')}/${repoRelativePath.replace(/^\/+/, '')}`
    void this.workspace.openWorkspaceFile(filePath, undefined, getGitFileBaseName(repoRelativePath))
  }

  private commitSnapshot(next: VirtualTabRuntimeSnapshot): void {
    this.snapshot = next
    for (const listener of this.listeners) {
      listener()
    }
  }

  private collectOpenEntries(layout: PaneLayoutState): {
    diffEntries: OpenVirtualTabEntry<GitDiffRequest>[]
    diffContentsEntries: OpenVirtualTabEntry<GitDiffRequest>[]
    snapshotEntries: OpenVirtualTabEntry<GitBlobSnapshotRequest>[]
  } {
    const seenDiffs = new Set<string>()
    const seenDiffContents = new Set<string>()
    const seenSnapshots = new Set<string>()
    const diffEntries: OpenVirtualTabEntry<GitDiffRequest>[] = []
    const diffContentsEntries: OpenVirtualTabEntry<GitDiffRequest>[] = []
    const snapshotEntries: OpenVirtualTabEntry<GitBlobSnapshotRequest>[] = []

    for (const pane of [layout.panes.primary, layout.panes.secondary]) {
      for (const tab of pane.tabs) {
        if (tab.kind === 'diff') {
          const tabKey = formatGitDiffTabKey(tab.diff.request)
          const workspaceRootPath = tab.diff.workspaceRootPath ?? this.workspaceRootPath ?? undefined
          if (!seenDiffs.has(tabKey)) {
            seenDiffs.add(tabKey)
            diffEntries.push({
              tabKey,
              cacheKey: diffCacheKey(tabKey),
              request: tab.diff.request,
              workspaceRootPath
            })
          }
          if (
            tab.diff.viewMode === 'rendered' &&
            isMarkdownFileName(tab.diff.request.path) &&
            !seenDiffContents.has(tabKey)
          ) {
            seenDiffContents.add(tabKey)
            diffContentsEntries.push({
              tabKey,
              cacheKey: diffContentsCacheKey(tabKey),
              request: tab.diff.request,
              workspaceRootPath
            })
          }
        } else if (tab.kind === 'snapshot') {
          const tabKey = formatGitSnapshotTabKey(tab.snapshot.request)
          if (seenSnapshots.has(tabKey)) continue
          seenSnapshots.add(tabKey)
          snapshotEntries.push({
            tabKey,
            cacheKey: snapshotCacheKey(tabKey),
            request: tab.snapshot.request,
            workspaceRootPath: tab.snapshot.workspaceRootPath ?? this.workspaceRootPath ?? undefined
          })
        }
      }
    }

    return { diffEntries, diffContentsEntries, snapshotEntries }
  }

  private syncOpenTabs(): void {
    const { diffEntries, diffContentsEntries, snapshotEntries } = this.collectOpenEntries(
      this.tabs.getLayout()
    )
    const nextOpenDiffKeys = new Set(diffEntries.map((entry) => entry.tabKey))
    const nextOpenDiffContentsKeys = new Set(diffContentsEntries.map((entry) => entry.tabKey))
    const nextOpenSnapshotKeys = new Set(snapshotEntries.map((entry) => entry.tabKey))
    const nextOpenCacheKeys = new Set<string>([
      ...diffEntries.map((entry) => entry.cacheKey),
      ...diffContentsEntries.map((entry) => entry.cacheKey),
      ...snapshotEntries.map((entry) => entry.cacheKey)
    ])

    this.openDiffKeys = nextOpenDiffKeys
    this.openDiffContentsKeys = nextOpenDiffContentsKeys
    this.openSnapshotKeys = nextOpenSnapshotKeys
    this.openCacheKeys = nextOpenCacheKeys

    for (const key of this.pendingCacheKeys) {
      if (!nextOpenCacheKeys.has(key)) {
        this.pendingCacheKeys.delete(key)
      }
    }

    const diffReconcile = reconcileEntries({
      prevMap: this.snapshot.diffsByKey,
      entries: diffEntries,
      openKeys: nextOpenDiffKeys,
      isImmutable: (entry) => isImmutableDiffKind(entry.request.kind),
      getCached: (entry) => {
        const diff = this.cache.getDiff(entry.cacheKey)
        return diff ? ({ status: 'loaded', diff } as const) : undefined
      },
      touchCache: (entry) => this.cache.touch(entry.cacheKey),
      canFetch: (entry) => Boolean(entry.workspaceRootPath) && !this.pendingCacheKeys.has(entry.cacheKey)
    })

    const diffContentsReconcile = reconcileEntries({
      prevMap: this.snapshot.diffContentsByKey,
      entries: diffContentsEntries,
      openKeys: nextOpenDiffContentsKeys,
      isImmutable: (entry) => isImmutableDiffKind(entry.request.kind),
      getCached: (entry) => {
        const contents = this.cache.getDiffContents(entry.cacheKey)
        return contents ? ({ status: 'loaded', contents } as const) : undefined
      },
      touchCache: (entry) => this.cache.touch(entry.cacheKey),
      canFetch: (entry) =>
        Boolean(this.git.diffContents) &&
        Boolean(entry.workspaceRootPath) &&
        !this.pendingCacheKeys.has(entry.cacheKey)
    })

    const snapReconcile = reconcileEntries({
      prevMap: this.snapshot.snapshotsByKey,
      entries: snapshotEntries,
      openKeys: nextOpenSnapshotKeys,
      isImmutable: (entry) => isImmutableSnapshotScope(entry.request.scope),
      getCached: (entry) => {
        const snapshot = this.cache.getSnapshot(entry.cacheKey)
        return snapshot ? ({ status: 'loaded', snapshot } as const) : undefined
      },
      touchCache: (entry) => this.cache.touch(entry.cacheKey),
      canFetch: (entry) => Boolean(entry.workspaceRootPath) && !this.pendingCacheKeys.has(entry.cacheKey)
    })

    if (diffReconcile.changed || diffContentsReconcile.changed || snapReconcile.changed) {
      this.commitSnapshot({
        diffsByKey: diffReconcile.nextMap,
        diffContentsByKey: diffContentsReconcile.nextMap,
        snapshotsByKey: snapReconcile.nextMap
      })
    }

    for (const entry of diffReconcile.toFetch) {
      this.fetchDiff(entry, entry.request)
    }
    for (const entry of diffContentsReconcile.toFetch) {
      this.fetchDiffContents(entry, entry.request)
    }
    for (const entry of snapReconcile.toFetch) {
      this.fetchSnapshot(entry)
    }
  }

  private fetchDiff(
    entry: OpenVirtualTabEntry<GitDiffRequest>,
    effectiveRequest: GitDiffRequest
  ): void {
    this.fetchVirtualEntry({
      entry,
      isOpenKey: (tabKey) => this.openDiffKeys.has(tabKey),
      fetchValue: (rootPath) => this.git.diff(rootPath, effectiveRequest),
      isImmutable: isImmutableDiffKind(entry.request.kind),
      stashHash: entry.request.kind === 'stash' ? entry.request.stashHash : undefined,
      toCacheValue: (diff) => ({ kind: 'diff', diff }),
      toLoadedState: (diff): GitDiffContentState => ({ status: 'loaded', diff }),
      errorFallback: 'Diff를 불러오지 못했습니다.',
      setState: (tabKey, state) => this.setDiffEntry(tabKey, state)
    })
  }

  private fetchDiffContents(
    entry: OpenVirtualTabEntry<GitDiffRequest>,
    effectiveRequest: GitDiffRequest
  ): void {
    const diffContentsFn = this.git.diffContents
    if (!diffContentsFn) return
    this.fetchVirtualEntry({
      entry,
      isOpenKey: (tabKey) => this.openDiffContentsKeys.has(tabKey),
      fetchValue: (rootPath) => diffContentsFn(rootPath, effectiveRequest),
      isImmutable: isImmutableDiffKind(entry.request.kind),
      stashHash: entry.request.kind === 'stash' ? entry.request.stashHash : undefined,
      toCacheValue: (contents) => ({ kind: 'diff-contents', contents }),
      toLoadedState: (contents): GitDiffContentsState => ({ status: 'loaded', contents }),
      errorFallback: '렌더링 비교 본문을 불러오지 못했습니다.',
      setState: (tabKey, state) => this.setDiffContentsEntry(tabKey, state)
    })
  }

  private fetchSnapshot(entry: OpenVirtualTabEntry<GitBlobSnapshotRequest>): void {
    this.fetchVirtualEntry({
      entry,
      isOpenKey: (tabKey) => this.openSnapshotKeys.has(tabKey),
      fetchValue: (rootPath) => this.git.readBlobSnapshot(rootPath, entry.request),
      isImmutable: isImmutableSnapshotScope(entry.request.scope),
      stashHash: entry.request.stashHash,
      toCacheValue: (snapshot) => ({ kind: 'snapshot', snapshot }),
      toLoadedState: (snapshot): SnapshotContentState => ({ status: 'loaded', snapshot }),
      errorFallback: '스냅샷을 불러오지 못했습니다.',
      setState: (tabKey, state) => this.setSnapshotEntry(tabKey, state)
    })
  }

  private fetchVirtualEntry<TRequest, TValue, TState>(params: {
    entry: OpenVirtualTabEntry<TRequest>
    isOpenKey: (tabKey: string) => boolean
    fetchValue: (rootPath: string) => Promise<TValue>
    isImmutable: boolean
    stashHash?: string
    toCacheValue: (value: TValue) => CachedVirtualTabValue
    toLoadedState: (value: TValue) => TState
    errorFallback: string
    setState: (tabKey: string, state: TState) => void
  }): void {
    const {
      entry,
      isOpenKey,
      fetchValue,
      isImmutable,
      stashHash,
      toCacheValue,
      toLoadedState,
      errorFallback,
      setState
    } = params
    const rootPath = entry.workspaceRootPath
    if (!rootPath) return
    const epoch = this.workspaceEpoch
    const nextSeq = (this.inFlightSeq.get(entry.cacheKey) ?? 0) + 1
    this.inFlightSeq.set(entry.cacheKey, nextSeq)
    this.pendingCacheKeys.add(entry.cacheKey)

    const isCurrent = (): boolean =>
      this.active &&
      this.workspaceEpoch === epoch &&
      isOpenKey(entry.tabKey) &&
      this.inFlightSeq.get(entry.cacheKey) === nextSeq

    void fetchValue(rootPath)
      .then((value) => {
        if (!isCurrent()) return
        if (isImmutable) {
          this.cache.set(entry.cacheKey, toCacheValue(value), {
            openCacheKeys: this.openCacheKeys,
            stashHash
          })
        }
        setState(entry.tabKey, toLoadedState(value))
      })
      .catch((error: unknown) => {
        if (!isCurrent()) return
        setState(entry.tabKey, {
          status: 'error',
          errorMessage: toErrorMessage(error, errorFallback)
        } as unknown as TState)
      })
      .finally(() => {
        if (this.inFlightSeq.get(entry.cacheKey) === nextSeq) {
          this.pendingCacheKeys.delete(entry.cacheKey)
        }
      })
  }

  private setDiffEntry(tabKey: string, state: GitDiffContentState): void {
    this.commitSnapshot({
      ...this.snapshot,
      diffsByKey: {
        ...this.snapshot.diffsByKey,
        [tabKey]: state
      }
    })
  }

  private setDiffContentsEntry(tabKey: string, state: GitDiffContentsState): void {
    this.commitSnapshot({
      ...this.snapshot,
      diffContentsByKey: {
        ...this.snapshot.diffContentsByKey,
        [tabKey]: state
      }
    })
  }

  private setSnapshotEntry(tabKey: string, state: SnapshotContentState): void {
    this.commitSnapshot({
      ...this.snapshot,
      snapshotsByKey: {
        ...this.snapshot.snapshotsByKey,
        [tabKey]: state
      }
    })
  }
}

function stripLoadingEntries<TState extends { status: string }>(
  map: Readonly<Record<string, TState>>
): Readonly<Record<string, TState>> {
  const hasLoading = Object.values(map).some((entry) => entry.status === 'loading')
  if (!hasLoading) return map
  const next: Record<string, TState> = {}
  for (const [key, entry] of Object.entries(map)) {
    if (entry.status !== 'loading') {
      next[key] = entry
    }
  }
  return next
}

function reconcileEntries<TEntry extends { tabKey: string }, TState extends { status: string }>(params: {
  prevMap: Readonly<Record<string, TState>>
  entries: readonly TEntry[]
  openKeys: ReadonlySet<string>
  isImmutable: (entry: TEntry) => boolean
  getCached: (entry: TEntry) => TState | undefined
  touchCache: (entry: TEntry) => void
  canFetch: (entry: TEntry) => boolean
}): {
  nextMap: Readonly<Record<string, TState>>
  changed: boolean
  toFetch: TEntry[]
} {
  const { prevMap, entries, openKeys, isImmutable, getCached, touchCache, canFetch } = params
  const nextMap: Record<string, TState> = {}
  let changed = false

  for (const [key, value] of Object.entries(prevMap)) {
    if (openKeys.has(key)) {
      nextMap[key] = value
    } else {
      changed = true
    }
  }

  const toFetch: TEntry[] = []
  for (const entry of entries) {
    const existing = nextMap[entry.tabKey]
    if (existing) {
      if (existing.status === 'loaded' && isImmutable(entry)) {
        touchCache(entry)
      }
      continue
    }

    if (isImmutable(entry)) {
      const cached = getCached(entry)
      if (cached) {
        nextMap[entry.tabKey] = cached
        changed = true
        continue
      }
    }

    if (canFetch(entry)) {
      nextMap[entry.tabKey] = { status: 'loading' } as unknown as TState
      changed = true
      toFetch.push(entry)
    }
  }

  return { nextMap: changed ? nextMap : prevMap, changed, toFetch }
}
