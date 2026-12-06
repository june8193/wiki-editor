import { describe, expect, it } from 'vitest'
import { createEmptyGitStatus, type GitStatus } from '@shared/git'
import { createFolderTreeGitDecorationResolver } from './folderTreeGitDecoration'

function makeRepoStatus(
  repoRoot: string,
  untrackedPaths: string[]
): GitStatus {
  return {
    ...createEmptyGitStatus(true, repoRoot),
    branch: 'main',
    untracked: untrackedPaths.map((path) => ({ path, status: '?' as const }))
  }
}

describe('createFolderTreeGitDecorationResolver', () => {
  it('returns untracked for untracked files and null for tracked files or non-git workspaces', () => {
    const status = makeRepoStatus('/repo', ['notes/new.md'])
    const resolver = createFolderTreeGitDecorationResolver(status, '/repo')

    expect(resolver.getDecoration('/repo/notes/new.md', 'file')).toBe('untracked')
    expect(resolver.getDecoration('/repo/notes/existing.md', 'file')).toBeNull()

    const nonGitResolver = createFolderTreeGitDecorationResolver(
      createEmptyGitStatus(false, '/repo'),
      '/repo'
    )
    expect(nonGitResolver.getDecoration('/repo/notes/new.md', 'file')).toBeNull()

    const nullResolver = createFolderTreeGitDecorationResolver(null, '/repo')
    expect(nullResolver.getDecoration('/repo/notes/new.md', 'file')).toBeNull()
  })

  it('propagates contains-untracked to all ancestor directories and keeps empty/clean folders null', () => {
    const status = makeRepoStatus('/repo', ['docs/guides/intro/new.md'])
    const resolver = createFolderTreeGitDecorationResolver(status, '/repo')

    expect(resolver.getDecoration('/repo/docs/guides/intro/new.md', 'file')).toBe('untracked')
    expect(resolver.getDecoration('/repo/docs/guides/intro', 'directory')).toBe('contains-untracked')
    expect(resolver.getDecoration('/repo/docs/guides', 'directory')).toBe('contains-untracked')
    expect(resolver.getDecoration('/repo/docs', 'directory')).toBe('contains-untracked')
    expect(resolver.getDecoration('/repo/empty-dir', 'directory')).toBeNull()
    expect(resolver.getDecoration('/repo/docs/other-dir', 'directory')).toBeNull()
  })

  it('handles subdirectory workspaces (repoRoot !== workspaceRoot) and Windows case/separator differences', () => {
    const status = makeRepoStatus('C:\\Repo', [
      'sub/docs/Draft.md',
      'outside/ignored-by-scope.md'
    ])
    const resolver = createFolderTreeGitDecorationResolver(status, 'c:/repo/SUB')

    expect(resolver.getDecoration('C:\\Repo\\Sub\\docs\\draft.md', 'file')).toBe('untracked')
    expect(resolver.getDecoration('c:/repo/sub/docs', 'directory')).toBe('contains-untracked')
    expect(resolver.getDecoration('C:\\Repo\\Sub', 'directory')).toBeNull()
    expect(resolver.getDecoration('C:\\Repo\\outside\\ignored-by-scope.md', 'file')).toBeNull()
    expect(resolver.getDecoration('C:\\Repo\\outside', 'directory')).toBeNull()
  })
})
