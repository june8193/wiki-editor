import type { GitDiffRequest } from '@shared/git'
import type { WikiApi } from '@shared/ipc'
import type { WindowInitContext } from '@shared/window'
import type { ConfirmActionDialogRequest } from '../utils/confirmPrompts'
import {
  createEditorWorkspaceStores,
  type EditorWorkspaceStores
} from './EditorWorkspaceStores'
import type { DirtyTabClosePrompt } from './RendererBufferSyncClient'
import { VirtualTabRuntime } from './VirtualTabRuntime'

export interface CoreWindowSessionOptions {
  wikiApi: Pick<WikiApi, 'buffer' | 'window' | 'workspace' | 'git' | 'shell'>
  loadInitContext?: () => Promise<WindowInitContext | null>
  getWorkspaceRootPath: () => string | null
  getActiveDiffChangedFiles?: (request: GitDiffRequest) => ReadonlySet<string> | undefined
  onWorkspaceSaved?: () => void
  onError: (message: string | null, error?: unknown) => void
  onConfirmCloseDirtyTab: (request: DirtyTabClosePrompt) => void
  onConfirmAction?: (request: ConfirmActionDialogRequest) => Promise<boolean>
}

/**
 * Shared non-React window session assembly shared by main and auxiliary windows:
 * directly wires `EditorWorkspaceStores`, `VirtualTabRuntime`, and `PaneNavigationCoordinator`
 * in-process without React `useEffect` context injection, and centralizes auto-save pause sync
 * and base window close-guard operations.
 */
export class CoreWindowSession {
  readonly editorStores: EditorWorkspaceStores
  readonly virtualTabs: VirtualTabRuntime

  private readonly bufferApi: WikiApi['buffer']
  private lastSentAutoSavePaused: boolean | null = null
  private stopRuntime: (() => void) | null = null

  constructor(options: CoreWindowSessionOptions) {
    this.bufferApi = options.wikiApi.buffer
    let virtualTabsRef: VirtualTabRuntime | null = null

    this.editorStores = createEditorWorkspaceStores({
      wikiApi: options.wikiApi,
      loadInitContext: options.loadInitContext,
      onWorkspaceSaved: options.onWorkspaceSaved,
      onError: options.onError,
      onConfirmCloseDirtyTab: options.onConfirmCloseDirtyTab,
      onConfirmAction: options.onConfirmAction,
      navigationRuntime: {
        getWorkspaceRootPath: options.getWorkspaceRootPath,
        getDiffTabsByKey: () => virtualTabsRef?.getSnapshot().diffTabsByKey ?? {},
        getSnapshotsByKey: () => virtualTabsRef?.getSnapshot().snapshotsByKey ?? {},
        getActiveDiffChangedFiles: options.getActiveDiffChangedFiles
      }
    })

    this.virtualTabs = new VirtualTabRuntime({
      git: options.wikiApi.git,
      workspace: {
        openWorkspaceFile: this.editorStores.syncClient.openWorkspaceFile
      },
      tabs: {
        getLayout: this.editorStores.tabStore.getSnapshot,
        subscribe: this.editorStores.tabStore.subscribe
      }
    })
    virtualTabsRef = this.virtualTabs
  }

  readonly closeGuard = {
    getDirtySummary: (): string | null => this.editorStores.syncClient.getDirtyCloseSummary(),
    saveDirtyBuffers: (): Promise<boolean> =>
      this.editorStores.syncClient.ensureCloseBuffersSaved()
  }

  syncAutoSavePaused = (paused: boolean): void => {
    if (this.lastSentAutoSavePaused === paused) return
    this.lastSentAutoSavePaused = paused
    void this.bufferApi.setAutoSavePaused(paused).catch(() => undefined)
  }

  start = (): (() => void) => {
    if (this.stopRuntime) {
      return () => {
        this.dispose()
      }
    }

    const stopSync = this.editorStores.syncClient.start()
    const stopDrag = this.editorStores.tabDragController.start()
    const stopNavigation = this.editorStores.navigation.start()
    const stopVirtualTabs = this.virtualTabs.start()

    this.stopRuntime = () => {
      stopVirtualTabs()
      stopNavigation()
      stopDrag()
      stopSync()
      this.stopRuntime = null
    }

    return () => {
      this.dispose()
    }
  }

  dispose = (): void => {
    this.stopRuntime?.()
  }
}
