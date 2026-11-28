import { useEffect, useRef, useSyncExternalStore } from 'react'
import type { WikiApi } from '@shared/ipc'
import {
  VirtualTabRuntime,
  type VirtualTabWorkspaceAdapter
} from '../stores/VirtualTabRuntime'
import type { PaneLayoutState } from '../stores/PaneTabStore'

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

  return {
    diffsByKey: snapshot.diffsByKey,
    snapshotsByKey: snapshot.snapshotsByKey,
    openDiffTargetFile: runtime.openDiffTargetFile,
    openSnapshotTargetFile: runtime.openSnapshotTargetFile,
    invalidateWorkingTree: runtime.invalidateWorkingTree,
    pruneStashes: runtime.pruneStashes
  }
}
