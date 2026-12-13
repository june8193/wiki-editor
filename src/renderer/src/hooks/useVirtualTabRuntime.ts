import { createContext, useContext, useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import type { WikiApi } from '@shared/ipc'
import type { GitDiffContentState } from '../components/GitDiffViewer'
import type { SnapshotContentState } from '../components/SnapshotViewer'
import {
  type GitDiffContentsState,
  VirtualTabRuntime,
  type VirtualTabWorkspaceAdapter
} from '../stores/VirtualTabRuntime'
import type { PaneLayoutState } from '../stores/PaneTabStore'

export interface VirtualTabRuntimeViewModel {
  diffsByKey: Readonly<Record<string, GitDiffContentState>>
  diffContentsByKey: Readonly<Record<string, GitDiffContentsState>>
  snapshotsByKey: Readonly<Record<string, SnapshotContentState>>
  openDiffTargetFile?: (repoRelativePath: string) => void
  resolveDiffDocumentPath?: (repoRelativePath: string) => string | undefined
  openSnapshotTargetFile?: (repoRelativePath: string) => void
}

const DEFAULT_VIRTUAL_TAB_RUNTIME_VIEW: VirtualTabRuntimeViewModel = {
  diffsByKey: {},
  diffContentsByKey: {},
  snapshotsByKey: {}
}

const VirtualTabRuntimeContext = createContext<VirtualTabRuntimeViewModel>(
  DEFAULT_VIRTUAL_TAB_RUNTIME_VIEW
)

export const VirtualTabRuntimeProvider = VirtualTabRuntimeContext.Provider

export function useVirtualTabRuntimeContext(): VirtualTabRuntimeViewModel {
  return useContext(VirtualTabRuntimeContext)
}

export interface UseVirtualTabRuntimeOptions {
  gitApi: WikiApi['git']
  openWorkspaceFile: VirtualTabWorkspaceAdapter['openWorkspaceFile']
  getLayout: () => PaneLayoutState
  subscribeLayout: (listener: () => void) => () => void
  workspaceRootPath?: string | null
  repoRoot?: string | null
}

/**
 * React binding hook over `VirtualTabRuntime`, providing unified async hydration,
 * bounded immutable LRU caching, working-tree invalidation, and target file navigation
 * for both main and auxiliary windows.
 */
export function useVirtualTabRuntime({
  gitApi,
  openWorkspaceFile,
  getLayout,
  subscribeLayout,
  workspaceRootPath = null,
  repoRoot = null
}: UseVirtualTabRuntimeOptions) {
  const callbacksRef = useRef({
    openWorkspaceFile,
    getLayout,
    subscribeLayout
  })
  callbacksRef.current = {
    openWorkspaceFile,
    getLayout,
    subscribeLayout
  }

  const runtimeRef = useRef<VirtualTabRuntime | null>(null)
  if (!runtimeRef.current) {
    runtimeRef.current = new VirtualTabRuntime({
      git: gitApi,
      workspace: {
        openWorkspaceFile: (filePath, targetPaneId, explicitName) =>
          callbacksRef.current.openWorkspaceFile(filePath, targetPaneId, explicitName)
      },
      tabs: {
        getLayout: () => callbacksRef.current.getLayout(),
        subscribe: (listener) => callbacksRef.current.subscribeLayout(listener)
      },
      workspaceRootPath,
      repoRoot
    })
  }

  const runtime = runtimeRef.current
  const snapshot = useSyncExternalStore(runtime.subscribe, runtime.getSnapshot, runtime.getSnapshot)

  useEffect(() => runtime.start(), [runtime])

  useEffect(() => {
    runtime.setWorkspaceContext(workspaceRootPath, repoRoot)
  }, [runtime, workspaceRootPath, repoRoot])

  return useMemo(
    () => ({
      diffsByKey: snapshot.diffsByKey,
      diffContentsByKey: snapshot.diffContentsByKey,
      snapshotsByKey: snapshot.snapshotsByKey,
      openDiffTargetFile: runtime.openDiffTargetFile,
      resolveDiffDocumentPath: runtime.resolveDiffDocumentPath,
      openSnapshotTargetFile: runtime.openSnapshotTargetFile,
      invalidateWorkingTree: runtime.invalidateWorkingTree,
      pruneStashes: runtime.pruneStashes
    }),
    [runtime, snapshot.diffsByKey, snapshot.diffContentsByKey, snapshot.snapshotsByKey]
  )
}
