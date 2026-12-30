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
import {
  formatGitDiffTabKey,
  getGitFileBaseName,
  toGitDiffRequest
} from '../utils/gitFilePresentation'
import { formatGitSnapshotTabKey, type PaneId, type PaneLayoutState } from './PaneTabStore'

export const VIRTUAL_TAB_CACHE_MAX_ENTRIES = 40
export const VIRTUAL_TAB_CACHE_MAX_BYTES = 12 * 1024 * 1024

export type GitDiffContentsState =
  | { status: 'loading' }
  | { status: 'loaded'; contents: GitDiffDocumentContents }
  | { status: 'error'; errorMessage: string }

/**
 * Resolved runtime state for a single open Diff tab, combining its patch state,
 * optional on-demand rendered comparison contents state, and workspace document path.
 */
export interface ResolvedDiffTabState {
  patch: GitDiffContentState
  contents?: GitDiffContentsState
  documentPath?: string
}

export interface VirtualTabGitAdapter {
  diff(workspaceRootPath: string, request: GitDiffRequest): Promise<GitFileDiff>
  diffContents?: (
    workspaceRootPath: string,
    request: GitDiffRequest
  ) => Promise<GitDiffDocumentContents>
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
  diffTabsByKey: Readonly<Record<string, ResolvedDiffTabState>>
  snapshotsByKey: Readonly<Record<string, SnapshotContentState>>
}

type ResourceKind = 'diff' | 'diff-contents' | 'snapshot'

const RESOURCE_KINDS: readonly ResourceKind[] = ['diff', 'diff-contents', 'snapshot']

interface ResourceTypeMap {
  diff: {
    request: GitDiffRequest
    value: GitFileDiff
    state: GitDiffContentState
  }
  'diff-contents': {
    request: GitDiffRequest
    value: GitDiffDocumentContents
    state: GitDiffContentsState
  }
  snapshot: {
    request: GitBlobSnapshotRequest
    value: GitBlobSnapshot
    state: SnapshotContentState
  }
}

type ResourceRequest<K extends ResourceKind> = ResourceTypeMap[K]['request']
type ResourceValue<K extends ResourceKind> = ResourceTypeMap[K]['value']
type ResourceState<K extends ResourceKind> = ResourceTypeMap[K]['state']

interface ResourceDescriptor<K extends ResourceKind> {
  cacheKeyPrefix: string
  errorFallback: string
  isImmutable: (request: ResourceRequest<K>) => boolean
  getStashHash: (request: ResourceRequest<K>) => string | undefined
  getByteSize: (value: ResourceValue<K>) => number
  toLoadedState: (value: ResourceValue<K>) => ResourceState<K>
  canFetch: (git: VirtualTabGitAdapter) => boolean
  fetch: (
    git: VirtualTabGitAdapter,
    rootPath: string,
    request: ResourceRequest<K>
  ) => Promise<ResourceValue<K>>
}

const DIFF_RESOURCE_METADATA = {
  isImmutable: (request: GitDiffRequest): boolean => isImmutableDiffKind(request.kind),
  getStashHash: (request: GitDiffRequest): string | undefined =>
    request.kind === 'stash' ? request.stashHash : undefined
}

const RESOURCE_DESCRIPTORS: { [K in ResourceKind]: ResourceDescriptor<K> } = {
  diff: {
    cacheKeyPrefix: 'diff:',
    errorFallback: 'Diff를 불러오지 못했습니다.',
    ...DIFF_RESOURCE_METADATA,
    getByteSize: (diff) => diff.rawPatch.length,
    toLoadedState: (diff) => ({ status: 'loaded', diff }),
    canFetch: () => true,
    fetch: (git, rootPath, request) => git.diff(rootPath, request)
  },
  'diff-contents': {
    cacheKeyPrefix: 'diff-contents:',
    errorFallback: '렌더링 비교 본문을 불러오지 못했습니다.',
    ...DIFF_RESOURCE_METADATA,
    getByteSize: (contents) =>
      (contents.oldContent?.length ?? 0) + (contents.newContent?.length ?? 0),
    toLoadedState: (contents) => ({ status: 'loaded', contents }),
    canFetch: (git) => Boolean(git.diffContents),
    fetch: (git, rootPath, request) => git.diffContents!(rootPath, request)
  },
  snapshot: {
    cacheKeyPrefix: 'snapshot:',
    errorFallback: '스냅샷을 불러오지 못했습니다.',
    isImmutable: (request) => isImmutableSnapshotScope(request.scope),
    getStashHash: (request) => request.stashHash,
    getByteSize: (snapshot) => snapshot.content.length,
    toLoadedState: (snapshot) => ({ status: 'loaded', snapshot }),
    canFetch: () => true,
    fetch: (git, rootPath, request) => git.readBlobSnapshot(rootPath, request)
  }
}

interface CachedResourceEntry {
  kind: ResourceKind
  value: unknown
  byteSize: number
  stashHash?: string
}

interface OpenResourceEntry<TRequest> {
  tabKey: string
  cacheKey: string
  request: TRequest
  workspaceRootPath?: string
}

type OpenResourceEntriesByKind = {
  [K in ResourceKind]: OpenResourceEntry<ResourceRequest<K>>[]
}

type ResourceStateMaps = {
  [K in ResourceKind]: Readonly<Record<string, ResourceState<K>>>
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
  private readonly entries = new Map<string, CachedResourceEntry>()
  private totalBytesCount = 0

  constructor(
    private readonly maxEntries: number,
    private readonly maxBytes: number
  ) {}

  get<K extends ResourceKind>(kind: K, cacheKey: string): ResourceValue<K> | undefined {
    const existing = this.entries.get(cacheKey)
    if (!existing || existing.kind !== kind) return undefined
    this.entries.delete(cacheKey)
    this.entries.set(cacheKey, existing)
    return existing.value as ResourceValue<K>
  }

  touch(cacheKey: string): void {
    const existing = this.entries.get(cacheKey)
    if (!existing) return
    this.entries.delete(cacheKey)
    this.entries.set(cacheKey, existing)
  }

  set<K extends ResourceKind>(
    kind: K,
    cacheKey: string,
    value: ResourceValue<K>,
    byteSize: number,
    options: { openCacheKeys?: ReadonlySet<string>; stashHash?: string } = {}
  ): void {
    const previous = this.entries.get(cacheKey)
    if (previous) {
      this.entries.delete(cacheKey)
      this.totalBytesCount -= previous.byteSize
    }

    this.entries.set(cacheKey, {
      kind,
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

function makeCacheKey(kind: ResourceKind, tabKey: string): string {
  return `${RESOURCE_DESCRIPTORS[kind].cacheKeyPrefix}${tabKey}`
}

function createEmptyResourceStateMaps(): ResourceStateMaps {
  return {
    diff: {},
    'diff-contents': {},
    snapshot: {}
  }
}

function createEmptyOpenKeysByKind(): Record<ResourceKind, Set<string>> {
  return {
    diff: new Set(),
    'diff-contents': new Set(),
    snapshot: new Set()
  }
}

function areResolvedDiffTabStatesEqual(
  prev: ResolvedDiffTabState | undefined,
  next: ResolvedDiffTabState
): boolean {
  return (
    prev !== undefined &&
    prev.patch === next.patch &&
    prev.contents === next.contents &&
    prev.documentPath === next.documentPath
  )
}

/**
 * Shared runtime for virtual tabs (`Diff` and `Snapshot`) across main and auxiliary windows:
 * handles async hydration through a single resource engine, bounded immutable LRU caching,
 * working-tree invalidation, stash pruning, and opening the target workspace file.
 */
export class VirtualTabRuntime {
  private readonly git: VirtualTabGitAdapter
  private readonly workspace: VirtualTabWorkspaceAdapter
  private readonly tabs: VirtualTabLayoutSource
  private readonly cache: ImmutableVirtualTabCache

  private readonly listeners = new Set<() => void>()
  private statesByKind: ResourceStateMaps = createEmptyResourceStateMaps()
  private openDiffEntries: OpenResourceEntry<GitDiffRequest>[] = []
  private snapshot: VirtualTabRuntimeSnapshot = {
    diffTabsByKey: {},
    snapshotsByKey: {}
  }

  private workspaceRootPath: string | null
  private repoRoot: string | null
  private active = false
  private workspaceEpoch = 0
  private unsubscribeTabs: (() => void) | null = null

  private readonly inFlightSeq = new Map<string, number>()
  private readonly pendingCacheKeys = new Set<string>()
  private openKeysByKind: Record<ResourceKind, Set<string>> = createEmptyOpenKeysByKind()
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
    this.openKeysByKind = createEmptyOpenKeysByKind()
    this.openCacheKeys.clear()
    this.cache.clear()

    let changed = false
    const stripKind = <K extends ResourceKind>(kind: K): void => {
      const stripped = stripLoadingEntries(this.statesByKind[kind])
      if (stripped !== this.statesByKind[kind]) {
        this.setStateMap(kind, stripped)
        changed = true
      }
    }
    for (const kind of RESOURCE_KINDS) {
      stripKind(kind)
    }
    if (changed) {
      this.commitDerivedSnapshot()
    }
    this.openDiffEntries = []
  }

  setWorkspaceContext = (workspaceRootPath: string | null, repoRoot: string | null = null): void => {
    const rootChanged = this.workspaceRootPath !== workspaceRootPath
    const repoRootChanged = this.repoRoot !== repoRoot
    this.workspaceRootPath = workspaceRootPath
    this.repoRoot = repoRoot
    if (!rootChanged) {
      if (repoRootChanged && this.active) {
        this.commitDerivedSnapshot()
      }
      return
    }
    this.workspaceEpoch += 1
    this.inFlightSeq.clear()
    this.pendingCacheKeys.clear()
    this.cache.clear()
    this.statesByKind = createEmptyResourceStateMaps()
    this.openDiffEntries = []
    this.commitSnapshot({
      diffTabsByKey: {},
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
    const openEntries = this.collectOpenEntries(this.tabs.getLayout())
    const targetDiffKey = targetDiffRequest ? formatGitDiffTabKey(targetDiffRequest) : null

    for (const kind of ['diff', 'diff-contents'] as const) {
      for (const entry of openEntries[kind]) {
        if (targetDiffKey && entry.tabKey !== targetDiffKey) {
          continue
        }
        if (
          (entry.request.kind === 'staged' || entry.request.kind === 'unstaged') &&
          entry.workspaceRootPath
        ) {
          if (
            kind === 'diff' &&
            targetDiffKey &&
            this.pendingCacheKeys.has(entry.cacheKey) &&
            this.statesByKind.diff[entry.tabKey]?.status === 'loading'
          ) {
            continue
          }
          const effectiveRequest = resolveEffectiveDiffRequest(entry.request, status)
          this.fetchResource(kind, entry, effectiveRequest)
        }
      }
    }

    if (targetDiffKey) return
    for (const entry of openEntries.snapshot) {
      if (entry.request.scope.kind === 'git-index' && entry.workspaceRootPath) {
        this.fetchResource('snapshot', entry, entry.request)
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
      this.collectOpenEntries(layout).diff.find((entry) => Boolean(entry.workspaceRootPath))
        ?.workspaceRootPath
    return this.resolveDocumentPathForRoot(repoRelativePath, tabRoot)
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
    const snapshotEntries = this.collectOpenEntries(layout).snapshot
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

  private resolveDocumentPathForRoot(
    repoRelativePath: string,
    workspaceRootPath: string | undefined
  ): string | undefined {
    const targetWorkspaceRoot = this.workspaceRootPath ?? workspaceRootPath
    if (!targetWorkspaceRoot) return undefined
    const resolved = resolveRepoFileInWorkspace(
      this.repoRoot ?? targetWorkspaceRoot,
      targetWorkspaceRoot,
      repoRelativePath
    )
    return resolved?.path
  }

  private commitSnapshot(next: VirtualTabRuntimeSnapshot): void {
    this.snapshot = next
    for (const listener of this.listeners) {
      listener()
    }
  }

  private buildNextDiffTabsMap(): Readonly<Record<string, ResolvedDiffTabState>> {
    const prevMap = this.snapshot.diffTabsByKey
    const nextMap: Record<string, ResolvedDiffTabState> = {}
    let changed = false

    for (const entry of this.openDiffEntries) {
      const patch = this.statesByKind.diff[entry.tabKey]
      if (!patch) {
        continue
      }
      const contents = this.statesByKind['diff-contents'][entry.tabKey]
      const documentPath = this.resolveDocumentPathForRoot(
        entry.request.path,
        entry.workspaceRootPath
      )
      const prevEntry = prevMap[entry.tabKey]
      const nextEntry: ResolvedDiffTabState = {
        patch,
        ...(contents !== undefined ? { contents } : {}),
        ...(documentPath !== undefined ? { documentPath } : {})
      }
      if (areResolvedDiffTabStatesEqual(prevEntry, nextEntry)) {
        nextMap[entry.tabKey] = prevEntry
      } else {
        nextMap[entry.tabKey] = nextEntry
        changed = true
      }
    }

    if (!changed && Object.keys(prevMap).length !== Object.keys(nextMap).length) {
      changed = true
    }

    return changed ? nextMap : prevMap
  }

  private commitDerivedSnapshot(): void {
    const nextDiffTabs = this.buildNextDiffTabsMap()
    const nextSnapshots = this.statesByKind.snapshot
    if (
      nextDiffTabs === this.snapshot.diffTabsByKey &&
      nextSnapshots === this.snapshot.snapshotsByKey
    ) {
      return
    }
    this.commitSnapshot({
      diffTabsByKey: nextDiffTabs,
      snapshotsByKey: nextSnapshots
    })
  }

  private collectOpenEntries(layout: PaneLayoutState): OpenResourceEntriesByKind {
    const seen = createEmptyOpenKeysByKind()
    const entries: OpenResourceEntriesByKind = {
      diff: [],
      'diff-contents': [],
      snapshot: []
    }

    const pushUnique = <K extends ResourceKind>(
      kind: K,
      tabKey: string,
      request: ResourceRequest<K>,
      workspaceRootPath: string | undefined
    ): void => {
      if (seen[kind].has(tabKey)) return
      seen[kind].add(tabKey)
      entries[kind].push({
        tabKey,
        cacheKey: makeCacheKey(kind, tabKey),
        request,
        workspaceRootPath
      })
    }

    for (const pane of [layout.panes.primary, layout.panes.secondary]) {
      for (const tab of pane.tabs) {
        if (tab.kind === 'diff') {
          const tabKey = formatGitDiffTabKey(tab.diff.request)
          const workspaceRootPath = tab.diff.workspaceRootPath ?? this.workspaceRootPath ?? undefined
          pushUnique('diff', tabKey, tab.diff.request, workspaceRootPath)
          if (tab.diff.viewMode === 'rendered' && isMarkdownFileName(tab.diff.request.path)) {
            pushUnique('diff-contents', tabKey, tab.diff.request, workspaceRootPath)
          }
        } else if (tab.kind === 'snapshot') {
          const tabKey = formatGitSnapshotTabKey(tab.snapshot.request)
          const workspaceRootPath =
            tab.snapshot.workspaceRootPath ?? this.workspaceRootPath ?? undefined
          pushUnique('snapshot', tabKey, tab.snapshot.request, workspaceRootPath)
        }
      }
    }

    return entries
  }

  private syncOpenTabs(): void {
    const openEntries = this.collectOpenEntries(this.tabs.getLayout())
    this.openDiffEntries = openEntries.diff

    const nextOpenKeysByKind = createEmptyOpenKeysByKind()
    const nextOpenCacheKeys = new Set<string>()
    for (const kind of RESOURCE_KINDS) {
      for (const entry of openEntries[kind]) {
        nextOpenKeysByKind[kind].add(entry.tabKey)
        nextOpenCacheKeys.add(entry.cacheKey)
      }
    }

    this.openKeysByKind = nextOpenKeysByKind
    this.openCacheKeys = nextOpenCacheKeys

    for (const key of this.pendingCacheKeys) {
      if (!nextOpenCacheKeys.has(key)) {
        this.pendingCacheKeys.delete(key)
      }
    }

    const toFetchCallbacks: Array<() => void> = []

    const reconcileAndQueue = <K extends ResourceKind>(kind: K): void => {
      const reconciled = this.reconcileKind(kind, openEntries[kind], nextOpenKeysByKind[kind])
      if (reconciled.changed) {
        this.setStateMap(kind, reconciled.nextMap)
      }
      if (reconciled.toFetch.length > 0) {
        toFetchCallbacks.push(() => {
          for (const entry of reconciled.toFetch) {
            this.fetchResource(kind, entry, entry.request)
          }
        })
      }
    }

    for (const kind of RESOURCE_KINDS) {
      reconcileAndQueue(kind)
    }

    this.commitDerivedSnapshot()

    for (const runFetch of toFetchCallbacks) {
      runFetch()
    }
  }

  private setStateMap<K extends ResourceKind>(
    kind: K,
    nextMap: Readonly<Record<string, ResourceState<K>>>
  ): void {
    this.statesByKind = {
      ...this.statesByKind,
      [kind]: nextMap
    }
  }

  private reconcileKind<K extends ResourceKind>(
    kind: K,
    entries: readonly OpenResourceEntry<ResourceRequest<K>>[],
    openKeys: ReadonlySet<string>
  ): {
    nextMap: Readonly<Record<string, ResourceState<K>>>
    changed: boolean
    toFetch: OpenResourceEntry<ResourceRequest<K>>[]
  } {
    const descriptor = RESOURCE_DESCRIPTORS[kind]
    return reconcileEntries({
      prevMap: this.statesByKind[kind],
      entries,
      openKeys,
      isImmutable: (entry) => descriptor.isImmutable(entry.request),
      getCached: (entry) => {
        const cached = this.cache.get(kind, entry.cacheKey)
        return cached !== undefined ? descriptor.toLoadedState(cached) : undefined
      },
      touchCache: (entry) => this.cache.touch(entry.cacheKey),
      canFetch: (entry) =>
        descriptor.canFetch(this.git) &&
        Boolean(entry.workspaceRootPath) &&
        !this.pendingCacheKeys.has(entry.cacheKey)
    })
  }

  private fetchResource<K extends ResourceKind>(
    kind: K,
    entry: OpenResourceEntry<ResourceRequest<K>>,
    effectiveRequest: ResourceRequest<K>
  ): void {
    const descriptor = RESOURCE_DESCRIPTORS[kind]
    if (!descriptor.canFetch(this.git)) return
    const rootPath = entry.workspaceRootPath
    if (!rootPath) return

    const epoch = this.workspaceEpoch
    const nextSeq = (this.inFlightSeq.get(entry.cacheKey) ?? 0) + 1
    this.inFlightSeq.set(entry.cacheKey, nextSeq)
    this.pendingCacheKeys.add(entry.cacheKey)

    const isCurrent = (): boolean =>
      this.active &&
      this.workspaceEpoch === epoch &&
      this.openKeysByKind[kind].has(entry.tabKey) &&
      this.inFlightSeq.get(entry.cacheKey) === nextSeq

    const isImmutable = descriptor.isImmutable(entry.request)
    const stashHash = descriptor.getStashHash(entry.request)

    void descriptor
      .fetch(this.git, rootPath, effectiveRequest)
      .then((value) => {
        if (!isCurrent()) return
        if (isImmutable) {
          this.cache.set(kind, entry.cacheKey, value, descriptor.getByteSize(value), {
            openCacheKeys: this.openCacheKeys,
            stashHash
          })
        }
        this.setResourceState(kind, entry.tabKey, descriptor.toLoadedState(value))
      })
      .catch((error: unknown) => {
        if (!isCurrent()) return
        this.setResourceState(kind, entry.tabKey, {
          status: 'error',
          errorMessage: toErrorMessage(error, descriptor.errorFallback)
        } as ResourceState<K>)
      })
      .finally(() => {
        if (this.inFlightSeq.get(entry.cacheKey) === nextSeq) {
          this.pendingCacheKeys.delete(entry.cacheKey)
        }
      })
  }

  private setResourceState<K extends ResourceKind>(
    kind: K,
    tabKey: string,
    state: ResourceState<K>
  ): void {
    const nextMap = {
      ...this.statesByKind[kind],
      [tabKey]: state
    } as Readonly<Record<string, ResourceState<K>>>
    this.setStateMap(kind, nextMap)
    this.commitDerivedSnapshot()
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
