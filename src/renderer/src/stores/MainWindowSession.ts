import type { AppConfig } from '@shared/config'
import type { WikiApi } from '@shared/ipc'
import type { WindowInitContext } from '@shared/window'
import type { ConfirmActionDialogRequest, ConfirmUnsavedChangesFn } from '../utils/confirmPrompts'
import {
  createEditorWorkspaceStores,
  type EditorWorkspaceStores
} from './EditorWorkspaceStores'
import { GitSession } from './GitSession'
import { MainWindowWorkspaceLifecycle } from './MainWindowWorkspaceLifecycle'
import type { DirtyTabClosePrompt } from './RendererBufferSyncClient'
import { VirtualTabRuntime } from './VirtualTabRuntime'
import { restoreWorkspacePaneLayout } from './workspaceLayoutPersistence'
import { WorkspaceTreeStore } from './WorkspaceTreeStore'

export interface MainWindowSessionConfirmCollaborator {
  confirmAction(request: ConfirmActionDialogRequest): Promise<boolean>
  confirmUnsavedChanges: ConfirmUnsavedChangesFn
  confirmCloseDirtyTab: (request: DirtyTabClosePrompt) => void
  isDialogOpen(): boolean
}

export interface MainWindowSessionUiCollaborator {
  reportError(message: string | null, error?: unknown): void
  removeRecentWorkspace?: (workspacePath: string) => void
  onEnterExplorerView(reason: 'startup' | 'switch'): void
}

export interface MainWindowSessionOptions {
  wikiApi: Pick<
    WikiApi,
    'window' | 'workspace' | 'workspaceState' | 'buffer' | 'git' | 'shell'
  >
  confirm: MainWindowSessionConfirmCollaborator
  ui: MainWindowSessionUiCollaborator
  debounceMs?: number
}

export interface MainWindowSessionSnapshot {
  isAutoSavePaused: boolean
  activeWorkspaceRoot: string | null
  activeGitRepoRoot: string | null
}

/**
 * Explicit main-window session assembly module connecting editor stores, virtual tab runtime,
 * workspace tree, Git session, and workspace lifecycle in a single dependency graph.
 */
export class MainWindowSession {
  readonly loadInitContext: () => Promise<WindowInitContext | null>
  readonly editorStores: EditorWorkspaceStores
  readonly virtualTabs: VirtualTabRuntime
  readonly tree: WorkspaceTreeStore
  readonly git: GitSession
  readonly workspaceLifecycle: MainWindowWorkspaceLifecycle

  private readonly bufferApi: WikiApi['buffer']
  private readonly confirm: MainWindowSessionConfirmCollaborator
  private removeRecentWorkspaceHandler?: (workspacePath: string) => void

  private frameDialogOpen = false
  private lastWorkspaceRoot: string | null = null
  private lastRepoRoot: string | null = null
  private lastSentAutoSavePaused: boolean | null = null
  private pendingVirtualTabContextSync = false
  private snapshot: MainWindowSessionSnapshot = {
    isAutoSavePaused: false,
    activeWorkspaceRoot: null,
    activeGitRepoRoot: null
  }
  private readonly listeners = new Set<() => void>()
  private stopSubRuntimes: (() => void) | null = null

  constructor(options: MainWindowSessionOptions) {
    const { wikiApi, confirm, ui, debounceMs } = options
    this.bufferApi = wikiApi.buffer
    this.confirm = confirm
    this.removeRecentWorkspaceHandler = ui.removeRecentWorkspace
    this.loadInitContext = () => this.workspaceLifecycle.loadInitContext()

    this.editorStores = createEditorWorkspaceStores({
      wikiApi,
      loadInitContext: this.loadInitContext,
      onWorkspaceSaved: () => void this.git.actions.refreshStatus(),
      onError: ui.reportError,
      onConfirmCloseDirtyTab: confirm.confirmCloseDirtyTab,
      onConfirmAction: confirm.confirmAction
    })

    const { bufferStore, tabStore, syncClient, navigation } = this.editorStores

    this.virtualTabs = new VirtualTabRuntime({
      git: wikiApi.git,
      workspace: {
        openWorkspaceFile: syncClient.openWorkspaceFile
      },
      tabs: {
        getLayout: tabStore.getSnapshot,
        subscribe: tabStore.subscribe
      }
    })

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
          this.removeRecentWorkspaceHandler?.(workspacePath),
        onEnterExplorerView: ui.onEnterExplorerView
      }
    })

    // Keep navigation in scope for workspace switch reset.
    void navigation
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot = (): MainWindowSessionSnapshot => this.snapshot

  private emit(): void {
    for (const listener of this.listeners) {
      listener()
    }
  }

  isAnyDialogOpen = (): boolean =>
    this.confirm.isDialogOpen() || this.git.getSnapshot().panelState.stashDialogScope !== null

  setFrameDialogOpen = (isOpen: boolean): void => {
    if (this.frameDialogOpen === isOpen) return
    this.frameDialogOpen = isOpen
    this.syncAutoSavePauseState()
  }

  setRemoveRecentWorkspace = (handler: (workspacePath: string) => void): void => {
    this.removeRecentWorkspaceHandler = handler
  }

  handleInitialConfigLoaded = (config: AppConfig): void => {
    this.workspaceLifecycle.handleInitialConfigLoaded(config)
  }

  refreshCleanConfig = (): Promise<void> => this.editorStores.syncClient.refreshCleanConfig()

  readonly closeGuard = {
    getDirtySummary: (): string | null => this.editorStores.syncClient.getDirtyCloseSummary(),
    saveDirtyBuffers: (): Promise<boolean> =>
      this.editorStores.syncClient.ensureCloseBuffersSaved(),
    onBeforeShowDialog: (): void => {
      this.git.actions.closeStashDialog()
    },
    onBeforeApproveClose: (): Promise<void> => this.workspaceLifecycle.flushWorkspaceState()
  }

  private syncAutoSavePauseState(): void {
    const gitSnapshot = this.git.getSnapshot()
    const nextPaused =
      this.frameDialogOpen ||
      this.confirm.isDialogOpen() ||
      gitSnapshot.panelState.stashDialogScope !== null ||
      gitSnapshot.isMutating

    if (this.lastSentAutoSavePaused !== nextPaused) {
      this.lastSentAutoSavePaused = nextPaused
      void this.bufferApi.setAutoSavePaused(nextPaused).catch(() => undefined)
    }

    if (this.snapshot.isAutoSavePaused !== nextPaused) {
      this.snapshot = { ...this.snapshot, isAutoSavePaused: nextPaused }
      this.emit()
    }
  }

  private syncWorkspaceAndGitContext(): void {
    const nextWorkspaceRoot = this.tree.getSnapshot().workspace?.rootPath ?? null
    const gitPanelState = this.git.getSnapshot().panelState
    const nextRepoRoot =
      gitPanelState.workspaceRootPath === nextWorkspaceRoot
        ? (gitPanelState.status?.repoRoot ?? null)
        : null

    const workspaceChanged = nextWorkspaceRoot !== this.lastWorkspaceRoot
    const repoChanged = nextRepoRoot !== this.lastRepoRoot

    if (workspaceChanged) {
      this.lastWorkspaceRoot = nextWorkspaceRoot
      this.git.setWorkspaceRootPath(nextWorkspaceRoot)
      this.editorStores.navigation.resetForWorkspaceSwitch()
    }

    if (workspaceChanged || repoChanged) {
      this.lastRepoRoot = nextRepoRoot
      if (!this.pendingVirtualTabContextSync) {
        this.pendingVirtualTabContextSync = true
        queueMicrotask(() => {
          this.pendingVirtualTabContextSync = false
          if (!this.stopSubRuntimes) return
          this.virtualTabs.setWorkspaceContext(this.lastWorkspaceRoot, this.lastRepoRoot)
        })
      }
      this.snapshot = {
        ...this.snapshot,
        activeWorkspaceRoot: nextWorkspaceRoot,
        activeGitRepoRoot: nextRepoRoot
      }
      this.emit()
    }
  }

  start = (): (() => void) => {
    if (this.stopSubRuntimes) {
      return () => {
        this.dispose()
      }
    }

    const stopSync = this.editorStores.syncClient.start()
    const stopDrag = this.editorStores.tabDragController.start()
    const stopVirtualTabs = this.virtualTabs.start()
    const stopTree = this.tree.start()
    const stopGit = this.git.start()
    const stopLifecycle = this.workspaceLifecycle.start()

    const unsubTree = this.tree.subscribe(() => {
      this.syncWorkspaceAndGitContext()
      this.workspaceLifecycle.syncPersistenceState()
    })
    const unsubGit = this.git.subscribe(() => {
      this.syncWorkspaceAndGitContext()
      this.syncAutoSavePauseState()
    })
    const unsubTabs = this.editorStores.tabStore.subscribe(() => {
      this.workspaceLifecycle.syncPersistenceState()
    })
    const unsubBuffers = this.editorStores.bufferStore.subscribe(() => {
      this.workspaceLifecycle.syncPersistenceState()
    })

    this.syncWorkspaceAndGitContext()
    this.syncAutoSavePauseState()

    this.stopSubRuntimes = () => {
      unsubBuffers()
      unsubTabs()
      unsubGit()
      unsubTree()
      stopLifecycle()
      stopGit()
      stopTree()
      stopVirtualTabs()
      this.editorStores.navigation.dispose()
      stopDrag()
      stopSync()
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
