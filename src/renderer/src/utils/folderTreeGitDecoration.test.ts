import { describe, expect, it } from 'vitest'
import { createEmptyGitStatus, type GitStatus } from '@shared/git'
import { createFolderTreeGitDecorationResolver } from './folderTreeGitDecoration'

function makeRepoStatus(
  repoRoot: string,
  untrackedPaths: string[],
  ignoredPaths: string[] = []
): GitStatus {
  return {
    ...createEmptyGitStatus(true, repoRoot),
    branch: 'main',
    untracked: untrackedPaths.map((path) => ({ path, status: '?' as const })),
    ignored: ignoredPaths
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

  it('marks ignored files, ignored directories, and all descendants inside ignored directories as ignored', () => {
    const status = makeRepoStatus(
      'C:\\Repo',
      ['sub/docs/new.md'],
      ['sub/secret.log', 'sub/node_modules/', 'sub/한글 무시 폴더/', 'outside/ignored.txt']
    )
    const resolver = createFolderTreeGitDecorationResolver(status, 'c:/repo/SUB')

    expect(resolver.getDecoration('C:\\Repo\\Sub\\secret.log', 'file')).toBe('ignored')
    expect(resolver.getDecoration('c:/repo/sub/node_modules', 'directory')).toBe('ignored')
    expect(resolver.getDecoration('c:/repo/sub/node_modules/pkg', 'directory')).toBe('ignored')
    expect(resolver.getDecoration('c:/repo/sub/node_modules/pkg/index.js', 'file')).toBe('ignored')
    expect(resolver.getDecoration('c:/repo/sub/한글 무시 폴더', 'directory')).toBe('ignored')
    expect(resolver.getDecoration('c:/repo/sub/한글 무시 폴더/deep/file.md', 'file')).toBe('ignored')
    expect(resolver.getDecoration('c:/repo/sub/docs', 'directory')).toBe('contains-untracked')
    expect(resolver.getDecoration('c:/repo/sub/docs/new.md', 'file')).toBe('untracked')
    expect(resolver.getDecoration('c:/repo/sub/clean.md', 'file')).toBeNull()
  })

  it('gives ignored priority over untracked/contains-untracked', () => {
    const status = makeRepoStatus(
      '/repo',
      ['dist/bundle.js'],
      ['dist/', 'conflict.log']
    )
    status.untracked.push({ path: 'conflict.log', status: '?' })
    const resolver = createFolderTreeGitDecorationResolver(status, '/repo')

    expect(resolver.getDecoration('/repo/dist', 'directory')).toBe('ignored')
    expect(resolver.getDecoration('/repo/dist/bundle.js', 'file')).toBe('ignored')
    expect(resolver.getDecoration('/repo/conflict.log', 'file')).toBe('ignored')
  })
})
