import { describe, expect, it } from 'vitest'
import {
  collectGitStagedPaths,
  collectGitStatusPaths,
  collectGitUnstagedPaths,
  createEmptyGitStatus,
  getGitChangedCount
} from './git'

describe('shared git helpers', () => {
  it('counts total staged, unstaged, and untracked files only when inside a git repo and excludes ignored', () => {
    expect(getGitChangedCount(null)).toBe(0)
    expect(
      getGitChangedCount({
        ...createEmptyGitStatus(false, 'C:\\wiki'),
        staged: [{ path: 'a.md', status: 'A' }],
        ignored: ['dist/']
      })
    ).toBe(0)

    const status = {
      ...createEmptyGitStatus(true, 'C:\\wiki'),
      staged: [{ path: 'a.md', status: 'A' as const }],
      unstaged: [
        { path: 'b.md', status: 'M' as const },
        { path: 'c.md', status: 'D' as const }
      ],
      untracked: [{ path: 'd.md', status: '?' as const }],
      ignored: ['node_modules/', 'secret.log']
    }

    expect(getGitChangedCount(status)).toBe(4)
    expect(collectGitStagedPaths(status)).toEqual(['a.md'])
    expect(collectGitUnstagedPaths(status, true)).toEqual(['b.md', 'c.md', 'd.md'])
    expect(collectGitStatusPaths(status, true)).toEqual(['a.md', 'b.md', 'c.md', 'd.md'])
  })
})
