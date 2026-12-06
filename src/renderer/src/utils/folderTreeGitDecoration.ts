import type { GitStatus } from '@shared/git'
import {
  getWorkspacePathKey,
  joinWorkspacePath,
  resolveRepoFileInWorkspace,
  type WorkspaceEntryKind
} from '@shared/workspace'

export type FolderTreeGitDecoration = 'ignored' | 'untracked' | 'contains-untracked' | null

export interface FolderTreeGitDecorationResolver {
  getDecoration: (entryPath: string, kind: WorkspaceEntryKind) => FolderTreeGitDecoration
}

const EMPTY_RESOLVER: FolderTreeGitDecorationResolver = {
  getDecoration: () => null
}

function normalizeRepoRelativePath(rawPath: string): string {
  return rawPath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
}

function isInsideIgnoredDirectory(key: string, ignoredDirKeys: ReadonlySet<string>): boolean {
  if (ignoredDirKeys.size === 0) return false
  if (ignoredDirKeys.has(key)) return true
  let slashIdx = key.lastIndexOf('/')
  while (slashIdx > 0) {
    const ancestorKey = key.slice(0, slashIdx)
    if (ignoredDirKeys.has(ancestorKey)) {
      return true
    }
    slashIdx = ancestorKey.lastIndexOf('/')
  }
  return false
}

/**
 * Builds an O(1)/depth-bounded lookup resolver for folder tree Git decorations from the current `GitStatus`.
 */
export function createFolderTreeGitDecorationResolver(
  status: GitStatus | null | undefined,
  workspaceRootPath: string | null | undefined
): FolderTreeGitDecorationResolver {
  if (!status || !status.isRepo || !status.repoRoot || !workspaceRootPath) {
    return EMPTY_RESOLVER
  }

  const ignoredFileKeys = new Set<string>()
  const ignoredDirKeys = new Set<string>()
  const untrackedFileKeys = new Set<string>()
  const containsUntrackedDirKeys = new Set<string>()

  for (const rawIgnored of status.ignored ?? []) {
    const isDirEntry = rawIgnored.endsWith('/') || rawIgnored.endsWith('\\')
    const cleanRel = normalizeRepoRelativePath(rawIgnored)
    if (!cleanRel) continue

    const key = getWorkspacePathKey(joinWorkspacePath(status.repoRoot, cleanRel))
    if (!key) continue
    if (isDirEntry) {
      ignoredDirKeys.add(key)
    } else {
      ignoredFileKeys.add(key)
    }
  }

  for (const item of status.untracked) {
    const cleanRel = normalizeRepoRelativePath(item.path)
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
      if (isInsideIgnoredDirectory(key, ignoredDirKeys)) {
        return 'ignored'
      }
      if (kind === 'file' && ignoredFileKeys.has(key)) {
        return 'ignored'
      }
      if (kind === 'directory') {
        return containsUntrackedDirKeys.has(key) ? 'contains-untracked' : null
      }
      return untrackedFileKeys.has(key) ? 'untracked' : null
    }
  }
}
