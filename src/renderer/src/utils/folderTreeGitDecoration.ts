import type { GitStatus } from '@shared/git'
import {
  getWorkspacePathKey,
  joinWorkspacePath,
  resolveRepoFileInWorkspace,
  type WorkspaceEntryKind
} from '@shared/workspace'

export type FolderTreeGitDecoration = 'untracked' | 'contains-untracked' | null

export interface FolderTreeGitDecorationResolver {
  getDecoration: (entryPath: string, kind: WorkspaceEntryKind) => FolderTreeGitDecoration
}

const EMPTY_RESOLVER: FolderTreeGitDecorationResolver = {
  getDecoration: () => null
}

/**
 * Builds an O(1) lookup resolver for folder tree Git decorations from the current `GitStatus`.
 */
export function createFolderTreeGitDecorationResolver(
  status: GitStatus | null | undefined,
  workspaceRootPath: string | null | undefined
): FolderTreeGitDecorationResolver {
  if (!status || !status.isRepo || !status.repoRoot || !workspaceRootPath) {
    return EMPTY_RESOLVER
  }

  const untrackedFileKeys = new Set<string>()
  const containsUntrackedDirKeys = new Set<string>()

  for (const item of status.untracked) {
    const cleanRel = item.path.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
    if (!cleanRel) continue
    const resolved = resolveRepoFileInWorkspace(status.repoRoot, workspaceRootPath, cleanRel)
    if (!resolved) continue

    const key = getWorkspacePathKey(resolved.path)
    if (key) {
      untrackedFileKeys.add(key)
    }

    const parts = resolved.relativePath.split('/').filter(Boolean)
    for (let i = 1; i < parts.length; i += 1) {
      const ancestorRel = parts.slice(0, i).join('/')
      const ancestorKey = getWorkspacePathKey(joinWorkspacePath(workspaceRootPath, ancestorRel))
      if (ancestorKey) {
        containsUntrackedDirKeys.add(ancestorKey)
      }
    }
  }

  return {
    getDecoration: (entryPath, kind) => {
      const key = getWorkspacePathKey(entryPath)
      if (!key) return null
      if (kind === 'directory') {
        return containsUntrackedDirKeys.has(key) ? 'contains-untracked' : null
      }
      return untrackedFileKeys.has(key) ? 'untracked' : null
    }
  }
}
