import type { WikiApi } from '@shared/ipc'
import { createWindowInitContextLoader, type WindowInitContext } from '@shared/window'
import type { ConfirmActionDialogRequest } from '../utils/confirmPrompts'
import { CoreWindowSession } from './CoreWindowSession'
import type { EditorWorkspaceStores } from './EditorWorkspaceStores'
import { getPaneActiveTab, type PaneLayoutState } from './PaneTabStore'
import type { DirtyTabClosePrompt } from './RendererBufferSyncClient'
import { describeTab } from './tabDescriptor'
import type { VirtualTabRuntime } from './VirtualTabRuntime'

export interface AuxiliaryWindowSessionConfirmCollaborator {
  confirmAction(request: ConfirmActionDialogRequest): Promise<boolean>
  confirmCloseDirtyTab: (request: DirtyTabClosePrompt) => void
  isDialogOpen(): boolean
}

export interface AuxiliaryWindowSessionUiCollaborator {
  reportError(message: string | null, error?: unknown): void
}

export interface AuxiliaryWindowSessionOptions {
  wikiApi: Pick<WikiApi, 'window' | 'workspace' | 'buffer' | 'git' | 'shell'>
  confirm: AuxiliaryWindowSessionConfirmCollaborator
  ui: AuxiliaryWindowSessionUiCollaborator
}

export interface AuxiliaryWindowSessionSnapshot {
  workspaceRootPath: string | null
  titleWorkspaceRootPath: string | null
  initWorkspaceRootPath: string | null
  isAutoSavePaused: boolean
}

/**
 * Derives the effective workspace root for an auxiliary window from its open detached tabs,
 * preferring the active tab before falling back to scanning both panes.
 */
export function deriveAuxiliaryWorkspaceRootPath(layout: PaneLayoutState): string | null {
  const activeTab = getPaneActiveTab(layout.panes[layout.activePaneId])
  if (activeTab) {
    const activeRoot = describeTab(activeTab).workspaceRootPath
    if (activeRoot) return activeRoot
  }
  for (const pane of [layout.panes.primary, layout.panes.secondary]) {
    for (const tab of pane.tabs) {
      const root = describeTab(tab).workspaceRootPath
      if (root) return root
    }
  }
  return null
}

/**
 * Symmetric auxiliary-window session owning initial context loading, detached-tab workspace root
 * derivation, auto-save pause sync, and the shared `CoreWindowSession` (`EditorWorkspaceStores`,
 * `VirtualTabRuntime`, and directly wired `PaneNavigationCoordinator`).
 */
export class AuxiliaryWindowSession {
  readonly loadInitContext: () => Promise<WindowInitContext | null>
  private readonly core: CoreWindowSession
  readonly editorStores: EditorWorkspaceStores
  readonly virtualTabs: VirtualTabRuntime
  readonly closeGuard: CoreWindowSession['closeGuard']

  private readonly confirm: AuxiliaryWindowSessionConfirmCollaborator
  private readonly listeners = new Set<() => void>()

  private frameDialogOpen = false
  private initWorkspaceRootPath: string | null = null
  private snapshot: AuxiliaryWindowSessionSnapshot = {
    workspaceRootPath: null,
    titleWorkspaceRootPath: null,
    initWorkspaceRootPath: null,
    isAutoSavePaused: false
  }
  private stopSubRuntimes: (() => void) | null = null

  constructor(options: AuxiliaryWindowSessionOptions) {
    const { wikiApi, confirm, ui } = options
    this.confirm = confirm
    this.loadInitContext = createWindowInitContextLoader(wikiApi.window)

    this.core = new CoreWindowSession({
      wikiApi,
      loadInitContext: this.loadInitContext,
      getWorkspaceRootPath: () => this.snapshot.workspaceRootPath,
      onError: ui.reportError,
      onConfirmCloseDirtyTab: confirm.confirmCloseDirtyTab,
      onConfirmAction: confirm.confirmAction
    })

    this.editorStores = this.core.editorStores
    this.virtualTabs = this.core.virtualTabs
    this.closeGuard = this.core.closeGuard
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot = (): AuxiliaryWindowSessionSnapshot => this.snapshot

  setFrameDialogOpen = (isOpen: boolean): void => {
    if (this.frameDialogOpen === isOpen) return
    this.frameDialogOpen = isOpen
    this.syncAutoSavePauseState()
  }

  private emitSnapshotIfChanged(next: AuxiliaryWindowSessionSnapshot): void {
    if (
      this.snapshot.workspaceRootPath === next.workspaceRootPath &&
      this.snapshot.titleWorkspaceRootPath === next.titleWorkspaceRootPath &&
      this.snapshot.initWorkspaceRootPath === next.initWorkspaceRootPath &&
      this.snapshot.isAutoSavePaused === next.isAutoSavePaused
    ) {
      return
    }
    this.snapshot = next
    for (const listener of this.listeners) {
      listener()
    }
  }

  private syncAutoSavePauseState(): void {
    const nextPaused = this.frameDialogOpen || this.confirm.isDialogOpen()
    this.core.syncAutoSavePaused(nextPaused)
    this.emitSnapshotIfChanged({
      ...this.snapshot,
      isAutoSavePaused: nextPaused
    })
  }

  private syncWorkspaceRootFromTabs(): void {
    const workspaceRootPath = deriveAuxiliaryWorkspaceRootPath(
      this.editorStores.tabStore.getSnapshot()
    )
    this.emitSnapshotIfChanged({
      ...this.snapshot,
      workspaceRootPath,
      titleWorkspaceRootPath: this.initWorkspaceRootPath ?? workspaceRootPath
    })
  }

  start = (): (() => void) => {
    if (this.stopSubRuntimes) {
      return () => {
        this.dispose()
      }
    }

    let cancelled = false
    const stopCore = this.core.start()
    const unsubTabs = this.editorStores.tabStore.subscribe(() => {
      this.syncWorkspaceRootFromTabs()
    })

    this.syncWorkspaceRootFromTabs()
    this.syncAutoSavePauseState()

    void this.loadInitContext().then((context) => {
      if (cancelled || !context?.initialWorkspacePath) return
      this.initWorkspaceRootPath = context.initialWorkspacePath
      this.emitSnapshotIfChanged({
        ...this.snapshot,
        initWorkspaceRootPath: this.initWorkspaceRootPath,
        titleWorkspaceRootPath: this.initWorkspaceRootPath
      })
    })

    this.stopSubRuntimes = () => {
      cancelled = true
      unsubTabs()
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
