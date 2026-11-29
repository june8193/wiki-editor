import { useSyncExternalStore } from 'react'
import { WorkspaceTreeStore, type WorkspaceTreeState } from '../stores/WorkspaceTreeStore'

export type { WorkspaceTreeState }

/**
 * React binding hook over `WorkspaceTreeStore`.
 */
export function useWorkspaceTree(store: WorkspaceTreeStore) {
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)

  return {
    workspace: snapshot.workspace,
    treeState: snapshot.treeState,
    markdownFiles: snapshot.markdownFiles,
    getExpandedDirs: store.getExpandedDirs,
    applyOpenedWorkspace: store.applyOpenedWorkspace,
    setSelectedTreePath: store.setSelectedTreePath,
    toggleSelectTreePath: store.toggleSelectTreePath,
    selectTreePathRange: store.selectTreePathRange,
    resolveCreateParentDir: store.resolveCreateParentDir,
    refreshTree: store.refreshTree,
    toggleDirectory: store.toggleDirectory,
    ensureExpanded: store.ensureExpanded,
    createEntry: store.createEntry,
    renameEntry: store.renameEntry,
    moveEntries: store.moveEntries,
    deleteEntries: store.deleteEntries
  }
}
