import { createContext, useContext } from 'react'
import type { SnapshotContentState } from '../components/SnapshotViewer'
import type { ResolvedDiffTabState } from '../stores/VirtualTabRuntime'

export interface VirtualTabRuntimeViewModel {
  diffTabsByKey: Readonly<Record<string, ResolvedDiffTabState>>
  snapshotsByKey: Readonly<Record<string, SnapshotContentState>>
  openDiffTargetFile?: (repoRelativePath: string) => void
  openSnapshotTargetFile?: (repoRelativePath: string) => void
}

const DEFAULT_VIRTUAL_TAB_RUNTIME_VIEW: VirtualTabRuntimeViewModel = {
  diffTabsByKey: {},
  snapshotsByKey: {}
}

const VirtualTabRuntimeContext = createContext<VirtualTabRuntimeViewModel>(
  DEFAULT_VIRTUAL_TAB_RUNTIME_VIEW
)

export const VirtualTabRuntimeProvider = VirtualTabRuntimeContext.Provider

export function useVirtualTabRuntimeContext(): VirtualTabRuntimeViewModel {
  return useContext(VirtualTabRuntimeContext)
}
