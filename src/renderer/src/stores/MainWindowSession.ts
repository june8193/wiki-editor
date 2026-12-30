import type { AppConfig } from '@shared/config'
import type {
  GitCompareChangedFile,
  GitCompareSummary,
  GitDiffRequest,
  GitStatus
} from '@shared/git'
import type { WikiApi } from '@shared/ipc'
import type { WindowInitContext } from '@shared/window'
import type { GitDiffNavigationProps } from '../components/GitDiffViewer'
import type { ConfirmActionDialogRequest, ConfirmUnsavedChangesFn } from '../utils/confirmPrompts'
import {
  CompareSession,
  type ComparePanelState,
  getOrderedVisibleCompareFiles
} from './CompareSession'
import { CoreWindowSession } from './CoreWindowSession'
import { type EditorWorkspaceStores } from './EditorWorkspaceStores'
import { GitSession, type GitSessionSnapshot } from './GitSession'
import { MainWindowWorkspaceLifecycle } from './MainWindowWorkspaceLifecycle'
import type { DirtyTabClosePrompt } from './RendererBufferSyncClient'
import { VirtualTabRuntime, type VirtualTabRuntimeSnapshot } from './VirtualTabRuntime'
import { restoreWorkspacePaneLayout } from './workspaceLayoutPersistence'
import { WorkspaceTreeStore } from './WorkspaceTreeStore'

export interface MainWindowSessionConfirmCollaborator {
  confirmAction(request: ConfirmActionDialogRequest): Promise<boolean>
  confirmUnsavedChanges: ConfirmUnsavedChangesFn
  confirmCloseDirtyTab: (request: DirtyTabClosePrompt) => void
  isDialogOpen(): boolean
  subscribeDialogOpen(listener: () => void): () => void
}

export interface MainWindowSessionUiCollaborator {
  reportError(message: string | null, error?: unknown): void
  onEnterExplorerView(reason: 'startup' | 'switch'): void
}

export interface MainWindowSessionConfigCollaborator {
  getSnapshot(): { config: Pick<AppConfig, 'gitAutoFetch' | 'gitAutoFetchIntervalMs'> }
  subscribe(listener: () => void): () => void
  removeRecentWorkspace(workspacePath: string): void
}

export interface MainWindowSessionOptions {
  wikiApi: Pick<
    WikiApi,
    'window' | 'workspace' | 'workspaceState' | 'buffer' | 'git' | 'shell'
  >
  confirm: MainWindowSessionConfirmCollaborator
  ui: MainWindowSessionUiCollaborator
  config: MainWindowSessionConfigCollaborator
  debounceMs?: number
}

function isMatchingCompareRequest(
  compareState: ComparePanelState,
  request: GitDiffRequest
): boolean {
  return (
    request.kind === 'branch-compare' &&
    compareState.summary !== null &&
    compareState.baseRef === request.baseRef &&
    compareState.compareRef === request.compareRef &&
    compareState.mode === request.mode
  )
}

export interface MainWindowSessionSnapshot {
  isAutoSavePaused: boolean
  activeWorkspaceRoot: string | null
  activeGitRepoRoot: string | null
  activeGitIsRepo: boolean | null
  activeGitStatus: GitStatus | null
  git: GitSessionSnapshot
  compare: ComparePanelState
  virtualTabs: VirtualTabRuntimeSnapshot
}

/**
 * Explicit main-window session assembly module connecting editor stores, virtual tab runtime,
 * workspace tree, Git session, Compare session, and workspace lifecycle in a single dependency graph.
 */
export class MainWindowSession {
  readonly loadInitContext: () => Promise<WindowInitContext | null>
  private readonly core: CoreWindowSession
  readonly editorStores: EditorWorkspaceStores
  readonly virtualTabs: VirtualTabRuntime
  readonly tree: WorkspaceTreeStore
  readonly git: GitSession
  readonly compare: CompareSession
  readonly workspaceLifecycle: MainWindowWorkspaceLifecycle

  private readonly confirm: MainWindowSessionConfirmCollaborator
  private readonly configSource: MainWindowSessionConfigCollaborator

  private lastWorkspaceRoot: string | null = null
  private lastRepoRoot: string | null = null
  private lastIsRepo: boolean | null = null
  private pendingVirtualTabContextSync = false
  private lastCompareSummary: GitCompareSummary | null = null
  private lastCompareFileFilter = ''
  private orderedCompareFiles: GitCompareChangedFile[] = []
  private readonly diffNavigationCache = new Map<string, GitDiffNavigationProps>()
  private snapshot: MainWindowSessionSnapshot
  private readonly listeners = new Set<() => void>()
  private stopSubRuntimes: (() => void) | null = null

  constructor(options: MainWindowSessionOptions) {
    const { wikiApi, confirm, ui, config, debounceMs } = options
    this.confirm = confirm
    this.configSource = config
    this.loadInitContext = () => this.workspaceLifecycle.loadInitContext()

    this.core = new CoreWindowSession({
      wikiApi,
      loadInitContext: this.loadInitContext,
      getWorkspaceRootPath: () => this.tree.getSnapshot().workspace?.rootPath ?? null,
      getActiveDiffChangedFiles: this.getActiveDiffChangedFiles,
      onWorkspaceSaved: () => void this.git.actions.refreshStatus(),
      onError: ui.reportError,
      onConfirmCloseDirtyTab: confirm.confirmCloseDirtyTab,
      onConfirmAction: confirm.confirmAction
    })

    this.editorStores = this.core.editorStores
    this.virtualTabs = this.core.virtualTabs

    const { bufferStore, tabStore, syncClient } = this.editorStores

    this.tree = new WorkspaceTreeStore({
      workspaceApi: wikiApi.workspace,
      onError: ui.reportError,
      onWorkspaceChanged: (event) => {
        void syncClient.reconcileWorkspaceBuffersWithDisk(event).then((warnings) => {
          if (warnings.length > 0) {
            ui.reportError(warnings.join(' '))
          }
        })
        void this.git.actions.refreshStatus()
      },
      onFileCreated: (created) => {
        syncClient.openCreatedFile(created)
        void this.git.actions.refreshStatus()
      },
      onEntryRenamed: (oldPath, renamed) => {
        syncClient.syncRenamedPath(oldPath, renamed)
        void this.git.actions.refreshStatus()
      },
      onEntryDeleted: (deletedPath) => {
        syncClient.syncDeletedPath(deletedPath)
        void this.git.actions.refreshStatus()
      }
    })

    this.git = new GitSession({
      gitApi: wikiApi.git,
      buffers: {
        getDirtySummary: syncClient.getDirtyWorkspaceSummary,
        saveDirtyBuffers: syncClient.ensureAllWorkspaceBuffersSaved,
        prepareDiscardPaths: syncClient.prepareWorkspacePathsForDiscard,
        finishDiscardPaths: syncClient.finishWorkspacePathsDiscard,
        reconcileWithDisk: syncClient.reconcileWorkspaceBuffersWithDisk,
        openWorkspaceFile: (filePath, explicitName) =>
          syncClient.openWorkspaceFile(filePath, undefined, explicitName)
      },
      diffTabs: {
        openDiffTab: tabStore.openDiffTab,
        closeAllUnstagedDiffTabs: tabStore.closeAllUnstagedDiffTabs,
        closeUnstagedDiffTabsForPaths: tabStore.closeUnstagedDiffTabsForPaths,
        closeUnstagedDiffTabsExcept: tabStore.closeUnstagedDiffTabsExcept,
        closeStagedDiffTabsExcept: tabStore.closeStagedDiffTabsExcept,
        reconcileStashDiffTabs: tabStore.reconcileStashDiffTabs,
        onWorkingTreeInvalidated: this.virtualTabs.invalidateWorkingTree,
        onStashesPruned: this.virtualTabs.pruneStashes
      },
      confirm: {
        confirmAction: confirm.confirmAction,
        confirmUnsavedChanges: confirm.confirmUnsavedChanges,
        isDialogOpen: confirm.isDialogOpen
      },
      refreshTree: this.tree.refreshTree
    })

    this.compare = new CompareSession({
      gitApi: wikiApi.git,
      diffTabs: {
        openDiffTab: this.git.actions.openFileDiff,
        reconcileBranchCompareDiffTabs: tabStore.reconcileBranchCompareDiffTabs
      }
    })

    this.workspaceLifecycle = new MainWindowWorkspaceLifecycle({
      workspaceApi: wikiApi.workspace,
      workspaceStateApi: wikiApi.workspaceState,
      windowApi: wikiApi.window,
      debounceMs,
      tree: {
        getExpandedDirs: this.tree.getExpandedDirs,
        applyOpenedWorkspace: this.tree.applyOpenedWorkspace
      },
      editor: {
        getDirtyWorkspaceSummary: syncClient.getDirtyWorkspaceSummary,
        ensureAllWorkspaceBuffersSaved: syncClient.ensureAllWorkspaceBuffersSaved,
        clearWorkspaceBuffers: syncClient.clearWorkspaceBuffers,
        restoreWorkspaceLayout: (restoreOptions) =>
          restoreWorkspacePaneLayout(syncClient, restoreOptions),
        getLatestLayoutSnapshot: () => ({
          layout: tabStore.getSnapshot(),
          buffers: bufferStore.getSnapshot()
        })
      },
      confirm: {
        confirmUnsavedChanges: confirm.confirmUnsavedChanges,
        isDialogOpen: () => this.isAnyDialogOpen()
      },
      ui: {
        reportError: ui.reportError,
        removeRecentWorkspace: (workspacePath) =>
          this.configSource.removeRecentWorkspace(workspacePath),
        onEnterExplorerView: ui.onEnterExplorerView
      }
    })

    this.snapshot = {
      isAutoSavePaused: false,
      activeWorkspaceRoot: null,
      activeGitRepoRoot: null,
      activeGitIsRepo: null,
      activeGitStatus: null,
      git: this.git.getSnapshot(),
      compare: this.compare.getSnapshot(),
      virtualTabs: this.virtualTabs.getSnapshot()
    }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot = (): MainWindowSessionSnapshot => this.snapshot

  private updateSnapshot(patch: Partial<MainWindowSessionSnapshot>): void {
    const next: MainWindowSessionSnapshot = {
      ...this.snapshot,
      ...patch
    }
    if (
      next.isAutoSavePaused === this.snapshot.isAutoSavePaused &&
      next.activeWorkspaceRoot === this.snapshot.activeWorkspaceRoot &&
      next.activeGitRepoRoot === this.snapshot.activeGitRepoRoot &&
      next.activeGitIsRepo === this.snapshot.activeGitIsRepo &&
      next.activeGitStatus === this.snapshot.activeGitStatus &&
      next.git === this.snapshot.git &&
      next.compare === this.snapshot.compare &&
      next.virtualTabs === this.snapshot.virtualTabs
    ) {
      return
    }
    this.snapshot = next
    for (const listener of this.listeners) {
      listener()
    }
  }

  private getActiveDiffChangedFiles = (
    request: GitDiffRequest
  ): ReadonlySet<string> | undefined => {
    const compareState = this.compare.getSnapshot()
    if (isMatchingCompareRequest(compareState, request) && compareState.summary) {
      return new Set(compareState.summary.files.map((file) => file.path))
    }
    const gitPanelState = this.git.getSnapshot().panelState
    const commitDetail = gitPanelState.graphState.commitDetail
    if (
      request.kind === 'commit' &&
      commitDetail.status === 'loaded' &&
      commitDetail.detail.hash === request.commitHash
    ) {
      return new Set(commitDetail.detail.files.map((file) => file.path))
    }
    const stashDetail = gitPanelState.stashDetail
    if (
      request.kind === 'stash' &&
      stashDetail.status === 'loaded' &&
      stashDetail.detail.hash === request.stashHash
    ) {
      return new Set(stashDetail.detail.files.map((file) => file.path))
    }
    if (request.kind === 'unstaged' && gitPanelState.status) {
      return new Set(gitPanelState.status.unstaged.map((file) => file.path))
    }
    if (request.kind === 'staged' && gitPanelState.status) {
      return new Set(gitPanelState.status.staged.map((file) => file.path))
    }
    return undefined
  }

  private syncOrderedCompareFiles(): void {
    const compareState = this.compare.getSnapshot()
    if (
      compareState.summary === this.lastCompareSummary &&
      compareState.fileFilter === this.lastCompareFileFilter
    ) {
      return
    }
    this.lastCompareSummary = compareState.summary
    this.lastCompareFileFilter = compareState.fileFilter
    this.orderedCompareFiles = compareState.summary
      ? getOrderedVisibleCompareFiles(compareState.summary.files, compareState.fileFilter)
      : []
  }

  getDiffNavigation = (request: GitDiffRequest): GitDiffNavigationProps | undefined => {
    const compareState = this.compare.getSnapshot()
    if (!isMatchingCompareRequest(compareState, request)) {
      return undefined
    }
    const index = this.orderedCompareFiles.findIndex(
      (file) => file.path === request.path && file.origPath === request.origPath
    )
    if (index < 0) {
      return undefined
    }
    const currentIndex = index + 1
    const totalCount = this.orderedCompareFiles.length
    const cacheKey = `${currentIndex}:${totalCount}`
    const cached = this.diffNavigationCache.get(cacheKey)
    if (cached) {
      return cached
    }
    const nav: GitDiffNavigationProps = {
      currentIndex,
      totalCount,
      onPrevFile: () => {
        const prev = this.orderedCompareFiles[index - 1]
        if (prev) {
          this.compare.actions.openCompareFileDiff(prev)
        }
      },
      onNextFile: () => {
        const next = this.orderedCompareFiles[index + 1]
        if (next) {
          this.compare.actions.openCompareFileDiff(next)
        }
      }
    }
    this.diffNavigationCache.set(cacheKey, nav)
    return nav
  }

  isAnyDialogOpen = (): boolean =>
    this.confirm.isDialogOpen() || this.git.getSnapshot().panelState.stashDialogScope !== null

  private syncAutoFetchFromConfig(
    config: Pick<AppConfig, 'gitAutoFetch' | 'gitAutoFetchIntervalMs'> = this.configSource.getSnapshot()
      .config
  ): void {
    this.git.setAutoFetchConfig({
      enabled: config.gitAutoFetch,
      intervalMs: config.gitAutoFetchIntervalMs
    })
  }

  handleInitialConfigLoaded = (config: AppConfig): void => {
    this.syncAutoFetchFromConfig(config)
    this.workspaceLifecycle.handleInitialConfigLoaded(config)
  }

  refreshCleanConfig = (): Promise<void> => this.editorStores.syncClient.refreshCleanConfig()

  readonly closeGuard = {
    getDirtySummary: (): string | null => this.core.closeGuard.getDirtySummary(),
    saveDirtyBuffers: (): Promise<boolean> => this.core.closeGuard.saveDirtyBuffers(),
    onBeforeShowDialog: (): void => {
      this.git.actions.closeStashDialog()
    },
    onBeforeApproveClose: (): Promise<void> => this.workspaceLifecycle.flushWorkspaceState()
  }

  private computeAutoSavePausePatch(): Pick<MainWindowSessionSnapshot, 'isAutoSavePaused'> {
    const gitSnapshot = this.git.getSnapshot()
    const nextPaused =
      this.confirm.isDialogOpen() ||
      gitSnapshot.panelState.stashDialogScope !== null ||
      gitSnapshot.isMutating

    this.core.syncAutoSavePaused(nextPaused)
    return { isAutoSavePaused: nextPaused }
  }

  private syncAutoSavePauseState(): void {
    this.updateSnapshot(this.computeAutoSavePausePatch())
  }

  private syncWorkspaceAndGitContext(extraPatch?: Partial<MainWindowSessionSnapshot>): void {
    const nextWorkspaceRoot = this.tree.getSnapshot().workspace?.rootPath ?? null
    const gitPanelState = this.git.getSnapshot().panelState
    const nextGitStatus =
      gitPanelState.workspaceRootPath === nextWorkspaceRoot ? gitPanelState.status : null
    const nextRepoRoot = nextGitStatus?.repoRoot ?? null
    const nextIsRepo = nextGitStatus?.isRepo ?? null

    const workspaceChanged = nextWorkspaceRoot !== this.lastWorkspaceRoot
    const repoChanged = nextRepoRoot !== this.lastRepoRoot
    const isRepoChanged = nextIsRepo !== this.lastIsRepo

    if (workspaceChanged) {
      this.lastWorkspaceRoot = nextWorkspaceRoot
      this.diffNavigationCache.clear()
      this.git.setWorkspaceRootPath(nextWorkspaceRoot)
      this.editorStores.navigation.resetForWorkspaceSwitch()
    }

    if (workspaceChanged || repoChanged || isRepoChanged) {
      this.lastRepoRoot = nextRepoRoot
      this.lastIsRepo = nextIsRepo
      this.compare.setWorkspaceContext(nextWorkspaceRoot, nextIsRepo)
      this.syncOrderedCompareFiles()

      if (!this.pendingVirtualTabContextSync) {
        this.pendingVirtualTabContextSync = true
        queueMicrotask(() => {
          this.pendingVirtualTabContextSync = false
          if (!this.stopSubRuntimes) return
          this.virtualTabs.setWorkspaceContext(this.lastWorkspaceRoot, this.lastRepoRoot)
        })
      }
      this.updateSnapshot({
        ...extraPatch,
        activeWorkspaceRoot: nextWorkspaceRoot,
        activeGitRepoRoot: nextRepoRoot,
        activeGitIsRepo: nextIsRepo,
        activeGitStatus: nextGitStatus
      })
      return
    }

    if (extraPatch || nextGitStatus !== this.snapshot.activeGitStatus) {
      this.updateSnapshot({
        ...extraPatch,
        activeGitStatus: nextGitStatus
      })
    }
  }

  start = (): (() => void) => {
    if (this.stopSubRuntimes) {
      return () => {
        this.dispose()
      }
    }

    const stopCore = this.core.start()
    const stopTree = this.tree.start()
    const stopGit = this.git.start()
    const stopLifecycle = this.workspaceLifecycle.start()

    const unsubTree = this.tree.subscribe(() => {
      this.syncWorkspaceAndGitContext()
      this.workspaceLifecycle.syncPersistenceState()
    })
    const unsubGit = this.git.subscribe(() => {
      this.syncWorkspaceAndGitContext({
        git: this.git.getSnapshot(),
        ...this.computeAutoSavePausePatch()
      })
    })
    const unsubCompare = this.compare.subscribe(() => {
      this.syncOrderedCompareFiles()
      this.updateSnapshot({ compare: this.compare.getSnapshot() })
    })
    const unsubVirtualTabs = this.virtualTabs.subscribe(() => {
      this.updateSnapshot({ virtualTabs: this.virtualTabs.getSnapshot() })
    })
    const unsubTabs = this.editorStores.tabStore.subscribe(() => {
      this.workspaceLifecycle.syncPersistenceState()
    })
    const unsubBuffers = this.editorStores.bufferStore.subscribe(() => {
      this.workspaceLifecycle.syncPersistenceState()
    })
    const unsubDialogOpen = this.confirm.subscribeDialogOpen(() => {
      this.syncAutoSavePauseState()
    })
    const unsubConfig = this.configSource.subscribe(() => {
      this.syncAutoFetchFromConfig()
    })

    let removeWindowListeners: (() => void) | null = null
    if (typeof document !== 'undefined' && typeof window !== 'undefined') {
      const syncVisibility = (): void => {
        this.git.setWindowVisible(document.visibilityState !== 'hidden')
      }
      const handleFocus = (): void => {
        this.git.onWindowFocus()
      }
      syncVisibility()
      document.addEventListener('visibilitychange', syncVisibility)
      window.addEventListener('focus', handleFocus)
      removeWindowListeners = () => {
        document.removeEventListener('visibilitychange', syncVisibility)
        window.removeEventListener('focus', handleFocus)
      }
    }

    this.syncAutoFetchFromConfig()
    this.syncOrderedCompareFiles()
    this.updateSnapshot({
      git: this.git.getSnapshot(),
      compare: this.compare.getSnapshot(),
      virtualTabs: this.virtualTabs.getSnapshot()
    })
    this.syncWorkspaceAndGitContext()
    this.syncAutoSavePauseState()

    this.stopSubRuntimes = () => {
      removeWindowListeners?.()
      unsubConfig()
      unsubDialogOpen()
      unsubBuffers()
      unsubTabs()
      unsubVirtualTabs()
      unsubCompare()
      unsubGit()
      unsubTree()
      stopLifecycle()
      stopGit()
      stopTree()
      stopCore()
      this.stopSubRuntimes = null
    }

    return () => {
      this.dispose()
    }
  }

  dispose = (): void => {
    this.stopSubRuntimes?.()
  }
}
