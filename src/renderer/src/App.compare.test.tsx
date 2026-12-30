import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createEmptyGitStatus,
  type GitCompareRefList,
  type GitCompareSummary,
  type GitDiffRequest
} from '@shared/git'
import { App } from './App'
import { clickActivityBarButton, switchWorkspaceFromView } from './test/appTestHelpers'
import { createInMemoryWikiApi } from './test/inMemoryWikiHarness'
import * as diffSyntaxHighlight from './utils/diffSyntaxHighlight'

vi.mock('mermaid', async () => (await import('./test/appTestHelpers')).createMermaidMockState().module)

function matchDiffLineText(expected: string) {
  return (_: string, el: Element | null) =>
    Boolean(el?.classList.contains('git-diff-line-text') && el.textContent === expected)
}

describe('Compare view shell, ref picker, and single-file diff navigation', () => {
  beforeEach(() => {
    document.documentElement.removeAttribute('data-theme')
    vi.useRealTimers()
  })

  it('shows Compare view in Activity Bar, toggles sidebar collapse, and renders empty states for no-workspace and non-git workspace', async () => {
    const user = userEvent.setup()
    const { api } = createInMemoryWikiApi(
      { recentWorkspaces: [] },
      {
        workspaces: {
          'C:/non-git': {
            'README.md': '# Non Git\n'
          }
        },
        selectedFolder: 'C:/non-git',
        git: {
          status: vi.fn(async (ws) => createEmptyGitStatus(false, ws))
        }
      }
    )
    window.wikiApi = api

    render(<App />)

    await clickActivityBarButton(user, 'Compare')
    expect(screen.getByRole('region', { name: '브랜치 비교' })).toBeInTheDocument()
    expect(screen.getByText(/열린 워크스페이스가 없습니다/)).toBeInTheDocument()

    // Clicking active Compare button again collapses left sidebar
    await clickActivityBarButton(user, 'Compare')
    expect(screen.queryByRole('complementary', { name: '왼쪽 사이드바' })).not.toBeInTheDocument()

    // Clicking again re-expands Compare panel
    await clickActivityBarButton(user, 'Compare')
    expect(screen.getByRole('region', { name: '브랜치 비교' })).toBeInTheDocument()

    // Open a non-Git workspace via Workspace view
    await clickActivityBarButton(user, '워크스페이스')
    await user.click(screen.getByRole('button', { name: '폴더 열기...' }))
    await waitFor(() => {
      expect(screen.getByText('non-git')).toBeInTheDocument()
    })

    await clickActivityBarButton(user, 'Compare')
    await waitFor(() => {
      expect(screen.getByText(/현재 워크스페이스는 Git 저장소가 아닙니다/)).toBeInTheDocument()
    })
  })

  it('auto-selects Base/Compare refs, filters grouped Ref picker popovers, swaps refs, and refreshes', async () => {
    const user = userEvent.setup()
    const refList: GitCompareRefList = {
      defaultBaseRef: 'main',
      currentRef: 'feat/compare',
      worktrees: [
        {
          id: 'wt:hotfix',
          kind: 'worktree',
          ref: 'abc1234',
          displayName: 'wt-hotfix (detached @ abc1234)',
          worktreeName: 'wt-hotfix',
          branchName: null,
          shortHash: 'abc1234',
          isDetached: true
        }
      ],
      localBranches: [
        {
          id: 'local:main',
          kind: 'local-branch',
          ref: 'main',
          displayName: 'main',
          branchName: 'main',
          shortHash: '1111111'
        },
        {
          id: 'local:feat/compare',
          kind: 'local-branch',
          ref: 'feat/compare',
          displayName: 'feat/compare',
          branchName: 'feat/compare',
          shortHash: '2222222',
          isCurrent: true
        }
      ],
      remoteBranches: [
        {
          id: 'remote:origin/main',
          kind: 'remote-branch',
          ref: 'origin/main',
          displayName: 'origin/main',
          branchName: 'origin/main',
          shortHash: '3333333'
        }
      ]
    }

    const compareRefsMock = vi.fn(async () => refList)
    const compareSummaryMock = vi.fn(
      async (_ws: string, req: { baseRef: string; compareRef: string; mode: 'three-dot' | 'two-dot' }): Promise<GitCompareSummary> => ({
        baseRef: req.baseRef,
        compareRef: req.compareRef,
        mode: req.mode,
        mergeBaseHash: '0000000',
        totalAdditions: 5,
        totalDeletions: 2,
        files: [],
        commits: []
      })
    )

    const { api } = createInMemoryWikiApi(
      {
        recentWorkspaces: ['C:/repo']
      },
      {
        workspaces: {
          'C:/repo': {
            'README.md': '# Repo\n'
          }
        },
        git: {
          status: vi.fn(async (ws) => ({
            ...createEmptyGitStatus(true, ws),
            branch: 'feat/compare'
          })),
          compareRefs: compareRefsMock,
          compareSummary: compareSummaryMock
        }
      }
    )
    window.wikiApi = api

    render(<App />)

    await waitFor(() => {
      expect(screen.getByText('repo')).toBeInTheDocument()
    })
    await clickActivityBarButton(user, 'Compare')

    await waitFor(() => {
      expect(compareSummaryMock).toHaveBeenCalledWith('C:/repo', {
        baseRef: 'main',
        compareRef: 'feat/compare',
        mode: 'three-dot'
      })
    })

    const baseTrigger = screen.getByRole('button', { name: /Base 기준 Ref 선택/ })
    const compareTrigger = screen.getByRole('button', { name: /Compare 대상 Ref 선택/ })
    expect(baseTrigger).toHaveTextContent('main')
    expect(compareTrigger).toHaveTextContent('feat/compare')

    // Open Base picker, verify groups, search, and select origin/main
    await user.click(baseTrigger)
    const popover = screen.getByRole('dialog', { name: 'Base Ref 선택' })
    expect(within(popover).getByText('Worktrees')).toBeInTheDocument()
    expect(within(popover).getByText('Local Branches')).toBeInTheDocument()
    expect(within(popover).getByText('Remote Branches')).toBeInTheDocument()

    const searchInput = within(popover).getByPlaceholderText('브랜치 또는 워크트리 검색...')
    await user.type(searchInput, 'origin')
    expect(within(popover).queryByText('wt-hotfix (detached @ abc1234)')).not.toBeInTheDocument()
    await user.click(within(popover).getByRole('button', { name: /origin\/main/ }))

    await waitFor(() => {
      expect(compareSummaryMock).toHaveBeenCalledWith('C:/repo', {
        baseRef: 'origin/main',
        compareRef: 'feat/compare',
        mode: 'three-dot'
      })
    })

    // Open Compare picker and select worktree
    await user.click(compareTrigger)
    const comparePopover = screen.getByRole('dialog', { name: 'Compare Ref 선택' })
    await user.click(within(comparePopover).getByRole('button', { name: /wt-hotfix/ }))

    await waitFor(() => {
      expect(compareSummaryMock).toHaveBeenCalledWith('C:/repo', {
        baseRef: 'origin/main',
        compareRef: 'abc1234',
        mode: 'three-dot'
      })
    })

    // Swap Base and Compare
    await user.click(screen.getByRole('button', { name: 'Base와 Compare 맞바꾸기' }))
    await waitFor(() => {
      expect(compareSummaryMock).toHaveBeenCalledWith('C:/repo', {
        baseRef: 'abc1234',
        compareRef: 'origin/main',
        mode: 'three-dot'
      })
    })

    // Refresh
    const refsCountBefore = compareRefsMock.mock.calls.length
    const summaryCountBefore = compareSummaryMock.mock.calls.length
    await user.click(screen.getByRole('button', { name: '비교 새로고침' }))
    await waitFor(() => {
      expect(compareRefsMock.mock.calls.length).toBeGreaterThan(refsCountBefore)
      expect(compareSummaryMock.mock.calls.length).toBeGreaterThan(summaryCountBefore)
    })
  })

  it('switches between 3-dot and 2-dot modes and updates the compare summary bar', async () => {
    const user = userEvent.setup()
    const compareSummaryMock = vi.fn(
      async (_ws: string, req: { baseRef: string; compareRef: string; mode: 'three-dot' | 'two-dot' }): Promise<GitCompareSummary> =>
        req.mode === 'three-dot'
          ? {
              baseRef: req.baseRef,
              compareRef: req.compareRef,
              mode: 'three-dot',
              mergeBaseHash: '0000000',
              totalAdditions: 10,
              totalDeletions: 3,
              files: [
                { path: 'docs/guide.md', status: 'M', additions: 10, deletions: 3, isBinary: false },
                { path: 'docs/extra.md', status: 'A', additions: 0, deletions: 0, isBinary: false }
              ],
              commits: []
            }
          : {
              baseRef: req.baseRef,
              compareRef: req.compareRef,
              mode: 'two-dot',
              mergeBaseHash: null,
              totalAdditions: 4,
              totalDeletions: 1,
              files: [{ path: 'docs/guide.md', status: 'M', additions: 4, deletions: 1, isBinary: false }],
              commits: []
            }
    )

    const { api } = createInMemoryWikiApi(
      { recentWorkspaces: ['C:/repo'] },
      {
        workspaces: { 'C:/repo': { 'docs/guide.md': '# Guide\n' } },
        git: {
          status: vi.fn(async (ws) => ({
            ...createEmptyGitStatus(true, ws),
            branch: 'feat/compare'
          })),
          compareRefs: vi.fn(async (): Promise<GitCompareRefList> => ({
            defaultBaseRef: 'main',
            currentRef: 'feat/compare',
            worktrees: [],
            localBranches: [
              { id: 'local:main', kind: 'local-branch', ref: 'main', displayName: 'main' },
              {
                id: 'local:feat/compare',
                kind: 'local-branch',
                ref: 'feat/compare',
                displayName: 'feat/compare',
                isCurrent: true
              }
            ],
            remoteBranches: []
          })),
          compareSummary: compareSummaryMock
        }
      }
    )
    window.wikiApi = api

    render(<App />)

    await waitFor(() => {
      expect(screen.getByText('repo')).toBeInTheDocument()
    })
    await clickActivityBarButton(user, 'Compare')

    await waitFor(() => {
      expect(screen.getByText('2 files changed')).toBeInTheDocument()
    })
    const summaryBar = screen.getByRole('status', { name: '비교 요약' })
    expect(summaryBar).toHaveTextContent('+10')
    expect(summaryBar).toHaveTextContent('-3')

    const twoDotBtn = screen.getByRole('button', { name: '2-dot (직접 비교)' })
    const threeDotBtn = screen.getByRole('button', { name: '3-dot (PR 방식)' })
    expect(threeDotBtn).toHaveAttribute('aria-pressed', 'true')
    expect(twoDotBtn).toHaveAttribute('aria-pressed', 'false')

    await user.click(twoDotBtn)
    await waitFor(() => {
      expect(screen.getByText('1 file changed')).toBeInTheDocument()
    })
    expect(twoDotBtn).toHaveAttribute('aria-pressed', 'true')
    expect(summaryBar).toHaveTextContent('+4')
    expect(summaryBar).toHaveTextContent('-1')
  })

  it('renders compressed Files tree with stats, filters files, preserves session state across view switches, and updates open branch-compare Diff tabs on mode change', async () => {
    const user = userEvent.setup()
    const diffMock = vi.fn(async (_ws: string, req: { kind: string; path: string; mode?: string; status: string }) => ({
      path: req.path,
      status: req.status as 'M' | 'A' | 'D',
      isBinary: false,
      isTruncated: false,
      existsInWorkspace: req.status !== 'D',
      rawPatch:
        req.mode === 'two-dot'
          ? '@@ -1,1 +1,1 @@\n-old two-dot\n+new two-dot\n'
          : '@@ -1,1 +1,1 @@\n-old three-dot\n+new three-dot\n'
    }))

    const { api } = createInMemoryWikiApi(
      { recentWorkspaces: ['C:/repo'] },
      {
        workspaces: {
          'C:/repo': {
            'src/features/auth/login.ts': 'export const login = true\n',
            'src/features/auth/session.ts': 'export const session = true\n'
          }
        },
        git: {
          status: vi.fn(async (ws) => ({
            ...createEmptyGitStatus(true, ws),
            branch: 'feat/compare'
          })),
          compareRefs: vi.fn(async (): Promise<GitCompareRefList> => ({
            defaultBaseRef: 'main',
            currentRef: 'feat/compare',
            worktrees: [],
            localBranches: [
              { id: 'local:main', kind: 'local-branch', ref: 'main', displayName: 'main' },
              {
                id: 'local:feat/compare',
                kind: 'local-branch',
                ref: 'feat/compare',
                displayName: 'feat/compare',
                isCurrent: true
              }
            ],
            remoteBranches: []
          })),
          compareSummary: vi.fn(
            async (_ws: string, req: { baseRef: string; compareRef: string; mode: 'three-dot' | 'two-dot' }): Promise<GitCompareSummary> => ({
              baseRef: req.baseRef,
              compareRef: req.compareRef,
              mode: req.mode,
              mergeBaseHash: req.mode === 'three-dot' ? '0000000' : null,
              totalAdditions: 20,
              totalDeletions: 9,
              files:
                req.mode === 'three-dot'
                  ? [
                      {
                        path: 'src/features/auth/login.ts',
                        status: 'M',
                        additions: 12,
                        deletions: 4,
                        isBinary: false
                      },
                      {
                        path: 'src/features/auth/session.ts',
                        status: 'A',
                        additions: 8,
                        deletions: 0,
                        isBinary: false
                      },
                      {
                        path: 'assets/logo.png',
                        status: 'M',
                        additions: null,
                        deletions: null,
                        isBinary: true
                      },
                      {
                        path: 'old/removed.md',
                        status: 'D',
                        additions: 0,
                        deletions: 5,
                        isBinary: false
                      }
                    ]
                  : [
                      {
                        path: 'src/features/auth/login.ts',
                        status: 'M',
                        additions: 12,
                        deletions: 4,
                        isBinary: false
                      }
                    ],
              commits: []
            })
          ),
          diff: diffMock
        }
      }
    )
    window.wikiApi = api

    render(<App />)

    await waitFor(() => {
      expect(screen.getByText('repo')).toBeInTheDocument()
    })
    await clickActivityBarButton(user, 'Compare')

    const comparePanel = screen.getByRole('region', { name: '브랜치 비교' })
    await waitFor(() => {
      expect(within(comparePanel).getByText('src/features/auth')).toBeInTheDocument()
    })
    const dirButton = within(comparePanel).getByRole('button', { name: 'src/features/auth' })
    expect(dirButton).toHaveClass('git-tree-dir-btn')
    expect(dirButton).not.toHaveClass('git-tree-dir-row')
    expect(dirButton.parentElement).toHaveClass('git-tree-dir-item')
    expect(dirButton.parentElement).not.toHaveClass('git-tree-branch')
    expect(dirButton).toHaveAttribute('aria-expanded', 'true')
    expect(dirButton).toHaveAttribute('title', 'src/features/auth')

    expect(within(comparePanel).getByText('login.ts')).toBeInTheDocument()
    expect(within(comparePanel).getByText('session.ts')).toBeInTheDocument()
    expect(within(comparePanel).getByText('Binary')).toBeInTheDocument()

    // Collapse and re-expand folder row
    await user.click(dirButton)
    expect(dirButton).toHaveAttribute('aria-expanded', 'false')
    expect(within(comparePanel).queryByText('login.ts')).not.toBeInTheDocument()
    await user.click(dirButton)
    expect(dirButton).toHaveAttribute('aria-expanded', 'true')
    expect(within(comparePanel).getByText('login.ts')).toBeInTheDocument()

    // Filter files
    const filterInput = within(comparePanel).getByRole('textbox', { name: '변경 파일 필터' })
    await user.type(filterInput, 'auth')
    expect(within(comparePanel).getByText('login.ts')).toBeInTheDocument()
    expect(within(comparePanel).queryByText('logo.png')).not.toBeInTheDocument()
    expect(within(comparePanel).queryByText('removed.md')).not.toBeInTheDocument()

    // Preserve session state across Activity Bar view switch
    await clickActivityBarButton(user, '탐색기')
    await clickActivityBarButton(user, 'Compare')
    const comparePanelReopened = screen.getByRole('region', { name: '브랜치 비교' })
    expect(within(comparePanelReopened).getByRole('textbox', { name: '변경 파일 필터' })).toHaveValue('auth')

    // Click login.ts to open branch-compare Diff tab
    await user.click(within(comparePanelReopened).getByRole('button', { name: /login\.ts/ }))

    const primaryPane = screen.getByTestId('pane-primary')
    await waitFor(() => {
      expect(within(primaryPane).getByText('main...feat/compare')).toBeInTheDocument()
      expect(within(primaryPane).getByText(matchDiffLineText('new three-dot'))).toBeInTheDocument()
    })
    expect(diffMock).toHaveBeenLastCalledWith(
      'C:/repo',
      expect.objectContaining({
        kind: 'branch-compare',
        mode: 'three-dot',
        mergeBaseHash: '0000000'
      })
    )

    // Switch to 2-dot and verify open Diff tab updates immediately
    await user.click(within(comparePanelReopened).getByRole('button', { name: '2-dot (직접 비교)' }))
    await waitFor(() => {
      expect(within(primaryPane).getByText('main..feat/compare')).toBeInTheDocument()
      expect(within(primaryPane).getByText(matchDiffLineText('new two-dot'))).toBeInTheDocument()
    })
    expect(diffMock).toHaveBeenLastCalledWith(
      'C:/repo',
      expect.objectContaining({
        kind: 'branch-compare',
        mode: 'two-dot',
        mergeBaseHash: null
      })
    )
  })

  it('navigates between filtered compare files via ↑/↓ in Diff viewer, opens editable files, and resets Compare session state on workspace switch', async () => {
    const user = userEvent.setup()

    const { api } = createInMemoryWikiApi(
      {
        recentWorkspaces: ['C:/repo-a', 'C:/repo-b']
      },
      {
        workspaces: {
          'C:/repo-a': {
            'docs/a.md': '# A\n',
            'z.md': '# Z\n'
          },
          'C:/repo-b': {
            'other.md': '# Other\n'
          }
        },
        git: {
          status: vi.fn(async (ws) => ({
            ...createEmptyGitStatus(true, ws),
            branch: ws === 'C:/repo-a' ? 'feat/a' : 'feat/b'
          })),
          compareRefs: vi.fn(async (ws): Promise<GitCompareRefList> =>
            ws === 'C:/repo-a'
              ? {
                  defaultBaseRef: 'main',
                  currentRef: 'feat/a',
                  worktrees: [],
                  localBranches: [
                    { id: 'local:main', kind: 'local-branch', ref: 'main', displayName: 'main' },
                    {
                      id: 'local:feat/a',
                      kind: 'local-branch',
                      ref: 'feat/a',
                      displayName: 'feat/a',
                      isCurrent: true
                    }
                  ],
                  remoteBranches: []
                }
              : {
                  defaultBaseRef: 'develop',
                  currentRef: 'feat/b',
                  worktrees: [],
                  localBranches: [
                    {
                      id: 'local:develop',
                      kind: 'local-branch',
                      ref: 'develop',
                      displayName: 'develop'
                    },
                    {
                      id: 'local:feat/b',
                      kind: 'local-branch',
                      ref: 'feat/b',
                      displayName: 'feat/b',
                      isCurrent: true
                    }
                  ],
                  remoteBranches: []
                }
          ),
          compareSummary: vi.fn(
            async (ws, req): Promise<GitCompareSummary> =>
              ws === 'C:/repo-a'
                ? {
                    baseRef: req.baseRef,
                    compareRef: req.compareRef,
                    mode: req.mode,
                    mergeBaseHash: '0000000',
                    totalAdditions: 3,
                    totalDeletions: 1,
                    files: [
                      { path: 'z.md', status: 'A', additions: 1, deletions: 0, isBinary: false },
                      { path: 'docs/a.md', status: 'M', additions: 2, deletions: 0, isBinary: false },
                      { path: 'docs/b.md', status: 'D', additions: 0, deletions: 1, isBinary: false }
                    ],
                    commits: []
                  }
                : {
                    baseRef: req.baseRef,
                    compareRef: req.compareRef,
                    mode: req.mode,
                    mergeBaseHash: '1111111',
                    totalAdditions: 1,
                    totalDeletions: 0,
                    files: [
                      { path: 'other.md', status: 'M', additions: 1, deletions: 0, isBinary: false }
                    ],
                    commits: []
                  }
          ),
          diff: vi.fn(async (_ws, req) => ({
            path: req.path,
            status: req.status,
            isBinary: false,
            isTruncated: false,
            existsInWorkspace: req.status !== 'D',
            rawPatch: `@@ -1,1 +1,1 @@\n-old ${req.path}\n+new ${req.path}\n`
          }))
        }
      }
    )
    window.wikiApi = api

    render(<App />)

    await waitFor(() => {
      expect(screen.getByText('repo-a')).toBeInTheDocument()
    })
    await clickActivityBarButton(user, 'Compare')

    const comparePanel = screen.getByRole('region', { name: '브랜치 비교' })
    await waitFor(() => {
      expect(within(comparePanel).getByText('a.md')).toBeInTheDocument()
    })

    // Click docs/a.md (first in tree order: docs/a.md, docs/b.md, z.md)
    await user.click(within(comparePanel).getByRole('button', { name: /a\.md/ }))

    const primaryPane = screen.getByTestId('pane-primary')
    await waitFor(() => {
      expect(within(primaryPane).getByText('1 / 3')).toBeInTheDocument()
    })

    const prevBtn = within(primaryPane).getByRole('button', { name: '이전 파일' })
    const nextBtn = within(primaryPane).getByRole('button', { name: '다음 파일' })
    expect(prevBtn).toBeDisabled()
    expect(nextBtn).toBeEnabled()
    expect(within(primaryPane).getByRole('button', { name: '파일 열기' })).toBeEnabled()

    // Navigate to docs/b.md (deleted)
    await user.click(nextBtn)
    await waitFor(() => {
      expect(within(primaryPane).getByText('2 / 3')).toBeInTheDocument()
      expect(
        within(primaryPane).getByRole('region', { name: 'docs/b.md Diff 뷰어' })
      ).toBeInTheDocument()
    })
    expect(within(primaryPane).getByRole('button', { name: '파일 열기' })).toBeDisabled()

    // Navigate to z.md (last)
    await user.click(within(primaryPane).getByRole('button', { name: '다음 파일' }))
    await waitFor(() => {
      expect(within(primaryPane).getByText('3 / 3')).toBeInTheDocument()
      expect(
        within(primaryPane).getByRole('region', { name: 'z.md Diff 뷰어' })
      ).toBeInTheDocument()
    })
    expect(within(primaryPane).getByRole('button', { name: '다음 파일' })).toBeDisabled()

    // Navigate back to docs/a.md and verify live filter update refreshes open Diff tab counter
    await user.click(within(primaryPane).getByRole('button', { name: '이전 파일' }))
    await user.click(within(primaryPane).getByRole('button', { name: '이전 파일' }))
    await waitFor(() => {
      expect(within(primaryPane).getByText('1 / 3')).toBeInTheDocument()
    })
    const filterInput = within(comparePanel).getByRole('textbox', { name: '변경 파일 필터' })
    await user.type(filterInput, 'a.md')
    await waitFor(() => {
      expect(within(primaryPane).getByText('1 / 1')).toBeInTheDocument()
    })
    await user.clear(filterInput)
    await waitFor(() => {
      expect(within(primaryPane).getByText('1 / 3')).toBeInTheDocument()
    })

    // Click 파일 열기
    await user.click(within(primaryPane).getByRole('button', { name: '파일 열기' }))
    await waitFor(() => {
      expect(within(primaryPane).getByRole('tab', { name: 'a.md' })).toBeInTheDocument()
    })

    // Type filter & switch mode, then switch workspace to repo-b and verify session reset
    await user.type(within(comparePanel).getByRole('textbox', { name: '변경 파일 필터' }), 'a.md')
    await user.click(within(comparePanel).getByRole('button', { name: '2-dot (직접 비교)' }))

    await switchWorkspaceFromView(user, /^repo-b$/)
    await clickActivityBarButton(user, 'Compare')

    const comparePanelB = screen.getByRole('region', { name: '브랜치 비교' })
    await waitFor(() => {
      expect(within(comparePanelB).getByText('other.md')).toBeInTheDocument()
    })
    expect(within(comparePanelB).getByRole('textbox', { name: '변경 파일 필터' })).toHaveValue('')
    expect(within(comparePanelB).getByRole('button', { name: '3-dot (PR 방식)' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(
      within(comparePanelB).getByRole('button', { name: /Base 기준 Ref 선택/ })
    ).toHaveTextContent('develop')
  })

  it('switches between Files (N) and Commits (M) sub-tabs, syncs counts/data on mode or ref changes, and shows empty state for 0 commits', async () => {
    const user = userEvent.setup()
    const compareSummaryMock = vi.fn(
      async (
        _ws: string,
        req: { baseRef: string; compareRef: string; mode: 'three-dot' | 'two-dot' }
      ): Promise<GitCompareSummary> => {
        if (req.baseRef === req.compareRef) {
          return {
            baseRef: req.baseRef,
            compareRef: req.compareRef,
            mode: req.mode,
            mergeBaseHash: '1111111',
            totalAdditions: 0,
            totalDeletions: 0,
            files: [],
            commits: []
          }
        }
        if (req.mode === 'two-dot') {
          return {
            baseRef: req.baseRef,
            compareRef: req.compareRef,
            mode: 'two-dot',
            mergeBaseHash: null,
            totalAdditions: 4,
            totalDeletions: 1,
            files: [{ path: 'docs/two-dot.md', status: 'M', additions: 4, deletions: 1, isBinary: false }],
            commits: [
              {
                hash: 'bbbb2222bbbb2222bbbb2222bbbb2222bbbb2222',
                shortHash: 'bbbb222',
                parents: ['aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111'],
                subject: 'Two-dot extra commit',
                authorName: 'Bob',
                committedAt: '2026-11-24T09:30:00Z',
                refs: []
              }
            ]
          }
        }
        return {
          baseRef: req.baseRef,
          compareRef: req.compareRef,
          mode: 'three-dot',
          mergeBaseHash: '0000000',
          totalAdditions: 10,
          totalDeletions: 2,
          files: [
            { path: 'docs/one.md', status: 'A', additions: 7, deletions: 0, isBinary: false },
            { path: 'docs/two.md', status: 'M', additions: 3, deletions: 2, isBinary: false }
          ],
          commits: [
            {
              hash: 'aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111',
              shortHash: 'aaaa111',
              parents: [],
              subject: 'Add compare docs',
              authorName: 'Alice',
              committedAt: '2026-11-24T08:15:00Z',
              refs: []
            },
            {
              hash: 'cccc3333cccc3333cccc3333cccc3333cccc3333',
              shortHash: 'cccc333',
              parents: ['aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111'],
              subject: 'Refine compare guide',
              authorName: 'Charlie',
              committedAt: '2026-11-24T08:45:00Z',
              refs: []
            }
          ]
        }
      }
    )

    const { api } = createInMemoryWikiApi(
      { recentWorkspaces: ['C:/repo'] },
      {
        workspaces: {
          'C:/repo': {
            'docs/one.md': '# One\n'
          }
        },
        git: {
          status: vi.fn(async (ws) => ({
            ...createEmptyGitStatus(true, ws),
            branch: 'feat/compare'
          })),
          compareRefs: vi.fn(async (): Promise<GitCompareRefList> => ({
            defaultBaseRef: 'main',
            currentRef: 'feat/compare',
            worktrees: [],
            localBranches: [
              { id: 'local:main', kind: 'local-branch', ref: 'main', displayName: 'main', branchName: 'main' },
              {
                id: 'local:feat/compare',
                kind: 'local-branch',
                ref: 'feat/compare',
                displayName: 'feat/compare',
                branchName: 'feat/compare',
                isCurrent: true
              }
            ],
            remoteBranches: []
          })),
          compareSummary: compareSummaryMock
        }
      }
    )
    window.wikiApi = api

    render(<App />)

    await waitFor(() => {
      expect(screen.getByText('repo')).toBeInTheDocument()
    })
    await clickActivityBarButton(user, 'Compare')

    const comparePanel = screen.getByRole('region', { name: '브랜치 비교' })
    const filesTab = await within(comparePanel).findByRole('tab', { name: 'Files (2)' })
    const commitsTab = within(comparePanel).getByRole('tab', { name: 'Commits (2)' })
    expect(filesTab).toHaveAttribute('aria-selected', 'true')
    expect(commitsTab).toHaveAttribute('aria-selected', 'false')

    // Switch to Commits tab
    await user.click(commitsTab)
    expect(commitsTab).toHaveAttribute('aria-selected', 'true')
    expect(within(comparePanel).queryByRole('textbox', { name: '변경 파일 필터' })).not.toBeInTheDocument()
    expect(within(comparePanel).getByText('aaaa111')).toBeInTheDocument()
    expect(within(comparePanel).getByText('Add compare docs')).toBeInTheDocument()
    expect(within(comparePanel).getByText('Alice')).toBeInTheDocument()
    expect(within(comparePanel).getByText('cccc333')).toBeInTheDocument()

    // Switch to 2-dot mode: both Files (1) and Commits (1) counts and commit list update
    await user.click(within(comparePanel).getByRole('button', { name: '2-dot (직접 비교)' }))
    await waitFor(() => {
      expect(within(comparePanel).getByRole('tab', { name: 'Files (1)' })).toBeInTheDocument()
      expect(within(comparePanel).getByRole('tab', { name: 'Commits (1)' })).toBeInTheDocument()
    })
    expect(within(comparePanel).getByText('bbbb222')).toBeInTheDocument()
    expect(within(comparePanel).getByText('Two-dot extra commit')).toBeInTheDocument()
    expect(within(comparePanel).queryByText('Add compare docs')).not.toBeInTheDocument()

    // Select same ref for Base -> 0 commits empty state
    await user.click(within(comparePanel).getByRole('button', { name: /Base 기준 Ref 선택/ }))
    const basePopover = screen.getByRole('dialog', { name: 'Base Ref 선택' })
    await user.click(within(basePopover).getByRole('button', { name: /feat\/compare/ }))
    await waitFor(() => {
      expect(within(comparePanel).getByRole('tab', { name: 'Files (0)' })).toBeInTheDocument()
      expect(within(comparePanel).getByRole('tab', { name: 'Commits (0)' })).toBeInTheDocument()
    })
    expect(within(comparePanel).getByText('비교 범위에 포함된 커밋이 없습니다.')).toBeInTheDocument()
  })

  it('toggles inline commit detail on commit click, copies full hash, and opens read-only commit Diff tab on file click', async () => {
    const user = userEvent.setup()
    const writeTextMock = vi.fn(async () => undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock }
    })

    const fullHash = 'aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111'
    const commitDetailMock = vi.fn(async (_ws: string, hash: string) => ({
      hash,
      shortHash: 'aaaa111',
      parents: [],
      subject: 'Add compare docs',
      body: 'Detailed commit body line',
      authorName: 'Alice',
      authorEmail: 'alice@example.com',
      committedAt: '2026-11-24T08:15:00Z',
      files: [{ path: 'docs/one.md', status: 'M' as const }]
    }))

    const diffMock = vi.fn(async (_ws: string, req: { kind: string; path: string; status: 'M' | 'A' | 'D' | 'R' | 'C' | '?' | 'U' }) => {
      if (req.kind === 'commit') {
        return {
          path: req.path,
          status: req.status,
          rawPatch: 'diff --git a/docs/one.md b/docs/one.md\n@@ -1 +1 @@\n-old\n+new\n',
          isBinary: false,
          isTruncated: false,
          existsInWorkspace: true
        }
      }
      return {
        path: req.path,
        status: req.status,
        rawPatch: '',
        isBinary: false,
        isTruncated: false,
        existsInWorkspace: true
      }
    })

    const { api } = createInMemoryWikiApi(
      { recentWorkspaces: ['C:/repo'] },
      {
        workspaces: {
          'C:/repo': {
            'docs/one.md': '# One\n'
          }
        },
        git: {
          status: vi.fn(async (ws) => ({
            ...createEmptyGitStatus(true, ws),
            branch: 'feat/compare'
          })),
          compareRefs: vi.fn(async (): Promise<GitCompareRefList> => ({
            defaultBaseRef: 'main',
            currentRef: 'feat/compare',
            worktrees: [],
            localBranches: [
              { id: 'local:main', kind: 'local-branch', ref: 'main', displayName: 'main', branchName: 'main' },
              {
                id: 'local:feat/compare',
                kind: 'local-branch',
                ref: 'feat/compare',
                displayName: 'feat/compare',
                branchName: 'feat/compare',
                isCurrent: true
              }
            ],
            remoteBranches: []
          })),
          compareSummary: vi.fn(async (_ws, req): Promise<GitCompareSummary> => ({
            baseRef: req.baseRef,
            compareRef: req.compareRef,
            mode: req.mode,
            mergeBaseHash: '0000000',
            totalAdditions: 1,
            totalDeletions: 1,
            files: [{ path: 'docs/one.md', status: 'M', additions: 1, deletions: 1, isBinary: false }],
            commits:
              req.mode === 'three-dot'
                ? [
                    {
                      hash: fullHash,
                      shortHash: 'aaaa111',
                      parents: [],
                      subject: 'Add compare docs',
                      authorName: 'Alice',
                      committedAt: '2026-11-24T08:15:00Z',
                      refs: []
                    }
                  ]
                : []
          })),
          commitDetail: commitDetailMock,
          diff: diffMock
        }
      }
    )
    window.wikiApi = api

    render(<App />)

    await waitFor(() => {
      expect(screen.getByText('repo')).toBeInTheDocument()
    })
    await clickActivityBarButton(user, 'Compare')

    const comparePanel = screen.getByRole('region', { name: '브랜치 비교' })
    const commitsTab = await within(comparePanel).findByRole('tab', { name: 'Commits (1)' })
    await user.click(commitsTab)

    const commitRowBtn = within(comparePanel).getByRole('button', { name: /Add compare docs/ })
    expect(commitRowBtn).toHaveAttribute('aria-expanded', 'false')

    await user.click(commitRowBtn)

    expect(commitDetailMock).toHaveBeenCalledWith('C:/repo', fullHash)
    const detailRegion = await within(comparePanel).findByRole('region', {
      name: 'aaaa111 커밋 상세'
    })
    expect(commitRowBtn).toHaveAttribute('aria-expanded', 'true')
    expect(within(detailRegion).getByText('Detailed commit body line')).toBeInTheDocument()
    expect(within(detailRegion).getByText('Alice <alice@example.com>')).toBeInTheDocument()

    // Copy full hash
    await user.click(within(detailRegion).getByRole('button', { name: '해시 복사' }))
    expect(writeTextMock).toHaveBeenCalledWith(fullHash)
    expect(within(detailRegion).getByText('복사됨')).toBeInTheDocument()

    // Click changed file inside inline commit detail -> opens read-only commit Diff tab
    await user.click(within(detailRegion).getByRole('button', { name: /one\.md/ }))

    const primaryPane = screen.getByTestId('pane-primary')
    await waitFor(() => {
      expect(within(primaryPane).getByRole('tab', { name: /one\.md \(aaaa111\)/ })).toBeInTheDocument()
      expect(within(primaryPane).getByText('Commit aaaa111')).toBeInTheDocument()
    })
    expect(diffMock).toHaveBeenCalledWith('C:/repo', {
      kind: 'commit',
      commitHash: fullHash,
      shortHash: 'aaaa111',
      path: 'docs/one.md',
      status: 'M'
    })

    // Toggle collapse by clicking commit row again
    await user.click(commitRowBtn)
    expect(commitRowBtn).toHaveAttribute('aria-expanded', 'false')
    expect(
      within(comparePanel).queryByRole('region', { name: 'aaaa111 커밋 상세' })
    ).not.toBeInTheDocument()

    // Re-expand and switch to 2-dot where commit is absent -> detail resets
    await user.click(commitRowBtn)
    await within(comparePanel).findByRole('region', { name: 'aaaa111 커밋 상세' })
    await user.click(within(comparePanel).getByRole('button', { name: '2-dot (직접 비교)' }))
    await waitFor(() => {
      expect(within(comparePanel).getByRole('tab', { name: 'Commits (0)' })).toBeInTheDocument()
    })
    expect(
      within(comparePanel).queryByRole('region', { name: 'aaaa111 커밋 상세' })
    ).not.toBeInTheDocument()
  })

  it('supports preview/pin multi-diff tabs via click, shift+click, dblclick, tab-bar dblclick, and reconciles all open compare diff tabs on mode change', async () => {
    const user = userEvent.setup()
    const { api } = createInMemoryWikiApi(
      { recentWorkspaces: ['C:/repo'] },
      {
        workspaces: {
          'C:/repo': {
            'docs/a.md': '# A',
            'docs/b.md': '# B',
            'docs/c.md': '# C'
          }
        },
        git: {
          status: vi.fn(async (ws) => ({
            ...createEmptyGitStatus(true, ws),
            branch: 'feat/compare'
          })),
          compareRefs: vi.fn(async (): Promise<GitCompareRefList> => ({
            defaultBaseRef: 'main',
            currentRef: 'feat/compare',
            worktrees: [],
            localBranches: [
              { id: 'local:main', kind: 'local-branch', ref: 'main', displayName: 'main' },
              {
                id: 'local:feat/compare',
                kind: 'local-branch',
                ref: 'feat/compare',
                displayName: 'feat/compare',
                isCurrent: true
              }
            ],
            remoteBranches: []
          })),
          compareSummary: vi.fn(async (_ws, req): Promise<GitCompareSummary> => {
            if (req.mode === 'two-dot') {
              return {
                baseRef: req.baseRef,
                compareRef: req.compareRef,
                mode: 'two-dot',
                mergeBaseHash: '2222222',
                totalAdditions: 2,
                totalDeletions: 0,
                files: [
                  { path: 'docs/a.md', status: 'M', additions: 1, deletions: 0, isBinary: false },
                  { path: 'docs/c.md', status: 'A', additions: 1, deletions: 0, isBinary: false }
                ],
                commits: []
              }
            }
            return {
              baseRef: req.baseRef,
              compareRef: req.compareRef,
              mode: 'three-dot',
              mergeBaseHash: '1111111',
              totalAdditions: 3,
              totalDeletions: 0,
              files: [
                { path: 'docs/a.md', status: 'M', additions: 1, deletions: 0, isBinary: false },
                { path: 'docs/b.md', status: 'M', additions: 1, deletions: 0, isBinary: false },
                { path: 'docs/c.md', status: 'A', additions: 1, deletions: 0, isBinary: false }
              ],
              commits: []
            }
          }),
          diff: vi.fn(async (_ws, req) => ({
            path: req.path,
            status: req.status,
            isBinary: false,
            isTruncated: false,
            existsInWorkspace: true,
            rawPatch: `@@ -1,1 +1,1 @@\n-old\n+new ${req.path} (${req.kind === 'branch-compare' ? req.mode : req.kind})\n`
          }))
        }
      }
    )
    window.wikiApi = api

    render(<App />)
    await waitFor(() => expect(screen.getByText('repo')).toBeInTheDocument())
    await clickActivityBarButton(user, 'Compare')

    const comparePanel = screen.getByRole('region', { name: '브랜치 비교' })
    await within(comparePanel).findByText('a.md')
    const primaryPane = screen.getByTestId('pane-primary')

    // 1. Single click opens preview tab (.is-preview)
    await user.click(within(comparePanel).getByRole('button', { name: /a\.md/ }))
    const tabA = await within(primaryPane).findByRole('tab', { name: /a\.md/ })
    expect(tabA.closest('.tab-item')).toHaveClass('is-preview')

    // 2. Single click on b.md replaces preview tab
    await user.click(within(comparePanel).getByRole('button', { name: /b\.md/ }))
    const tabB = await within(primaryPane).findByRole('tab', { name: /b\.md/ })
    expect(tabB.closest('.tab-item')).toHaveClass('is-preview')
    expect(within(primaryPane).queryByRole('tab', { name: /a\.md/ })).not.toBeInTheDocument()

    // 3. Double click on tab bar preview tab pins it (removes .is-preview)
    await user.dblClick(tabB)
    expect(tabB.closest('.tab-item')).not.toHaveClass('is-preview')

    // 4. Shift+click on a.md opens a pinned tab alongside tabB
    await user.keyboard('{Shift>}')
    await user.click(within(comparePanel).getByRole('button', { name: /a\.md/ }))
    await user.keyboard('{/Shift}')
    const pinnedA = await within(primaryPane).findByRole('tab', { name: /a\.md/ })
    expect(pinnedA.closest('.tab-item')).not.toHaveClass('is-preview')
    expect(within(primaryPane).getByRole('tab', { name: /b\.md/ })).toBeInTheDocument()

    // 5. Single click on c.md opens a new preview tab alongside pinned A and pinned B
    await user.click(within(comparePanel).getByRole('button', { name: /c\.md/ }))
    const previewC = await within(primaryPane).findByRole('tab', { name: /c\.md/ })
    expect(previewC.closest('.tab-item')).toHaveClass('is-preview')
    expect(within(primaryPane).getAllByRole('tab')).toHaveLength(3)

    // 6. Switch to 2-dot mode -> b.md (out-of-range) closes, a.md (pinned) and c.md (preview) remain and preserve isPreview
    await user.click(within(comparePanel).getByRole('button', { name: '2-dot (직접 비교)' }))
    await waitFor(() => {
      expect(within(primaryPane).queryByRole('tab', { name: /b\.md/ })).not.toBeInTheDocument()
    })
    const remainingA = within(primaryPane).getByRole('tab', { name: /a\.md/ })
    const remainingC = within(primaryPane).getByRole('tab', { name: /c\.md/ })
    expect(remainingA.closest('.tab-item')).not.toHaveClass('is-preview')
    expect(remainingC.closest('.tab-item')).toHaveClass('is-preview')
    expect(within(primaryPane).getByText('new docs/c.md (two-dot)')).toBeInTheDocument()
  })

  it('supports right-click context menu on Compare files and compressed folders, opening pinned diff tabs and copying paths with error reporting', async () => {
    const user = userEvent.setup()
    let shouldFailCopy = false
    const copiedTexts: string[] = []
    const { api } = createInMemoryWikiApi(
      { recentWorkspaces: ['C:/repo'] },
      {
        workspaces: {
          'C:/repo': {
            'a/b/c/file.md': '# File'
          }
        },
        clipboard: {
          writeText: vi.fn(async (text: string) => {
            if (shouldFailCopy) {
              throw new Error('클립보드 접근 거부')
            }
            copiedTexts.push(text)
          })
        },
        git: {
          status: vi.fn(async (ws) => ({
            ...createEmptyGitStatus(true, ws),
            branch: 'feat/compare'
          })),
          compareRefs: vi.fn(async (): Promise<GitCompareRefList> => ({
            defaultBaseRef: 'main',
            currentRef: 'feat/compare',
            worktrees: [],
            localBranches: [
              { id: 'local:main', kind: 'local-branch', ref: 'main', displayName: 'main' },
              {
                id: 'local:feat/compare',
                kind: 'local-branch',
                ref: 'feat/compare',
                displayName: 'feat/compare',
                isCurrent: true
              }
            ],
            remoteBranches: []
          })),
          compareSummary: vi.fn(async (_ws, req): Promise<GitCompareSummary> => ({
            baseRef: req.baseRef,
            compareRef: req.compareRef,
            mode: req.mode,
            mergeBaseHash: '1111111',
            totalAdditions: 1,
            totalDeletions: 0,
            files: [{ path: 'a/b/c/file.md', status: 'M', additions: 1, deletions: 0, isBinary: false }],
            commits: []
          })),
          diff: vi.fn(async (_ws, req) => ({
            path: req.path,
            status: req.status,
            isBinary: false,
            isTruncated: false,
            existsInWorkspace: true,
            rawPatch: '@@ -1 +1 @@\n-old\n+new\n'
          }))
        }
      }
    )
    window.wikiApi = api

    render(<App />)
    await waitFor(() => expect(screen.getByText('repo')).toBeInTheDocument())
    await clickActivityBarButton(user, 'Compare')

    const comparePanel = screen.getByRole('region', { name: '브랜치 비교' })
    const dirRow = await within(comparePanel).findByTitle('a/b/c')
    const fileRow = within(comparePanel).getByTitle('a/b/c/file.md')

    // Compressed folder right-click -> relative & absolute copy
    fireEvent.contextMenu(dirRow)
    const dirMenu = screen.getByRole('menu')
    expect(within(dirMenu).queryByRole('menuitem', { name: '새 탭에서 Diff 열기' })).toBeNull()
    await user.click(within(dirMenu).getByRole('menuitem', { name: '상대 경로 복사' }))
    expect(copiedTexts).toEqual(['a/b/c'])

    fireEvent.contextMenu(dirRow)
    await user.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: '절대 경로 복사' }))
    expect(copiedTexts).toEqual(['a/b/c', 'C:/repo/a/b/c'])

    // File right-click -> open pinned diff tab
    fireEvent.contextMenu(fileRow)
    const fileMenu = screen.getByRole('menu')
    await user.click(within(fileMenu).getByRole('menuitem', { name: '새 탭에서 Diff 열기' }))
    const primaryPane = screen.getByTestId('pane-primary')
    const diffTab = await within(primaryPane).findByRole('tab', { name: /file\.md/ })
    expect(diffTab.closest('.tab-item')).not.toHaveClass('is-preview')

    // Clipboard failure reports through global error banner
    shouldFailCopy = true
    fireEvent.contextMenu(fileRow)
    await user.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: '상대 경로 복사' }))
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('클립보드 접근 거부')
    })
  })

  it('isolates open GitDiffViewer from Compare panel filter typing, folder toggling, subtab switches, and sidebar resizing', async () => {
    const user = userEvent.setup()
    const summary: GitCompareSummary = {
      baseRef: 'main',
      compareRef: 'feat/compare',
      mode: 'three-dot',
      mergeBaseHash: 'base1111',
      files: [
        { path: 'docs/alpha.md', status: 'M', additions: 1, deletions: 1, isBinary: false },
        { path: 'docs/beta.md', status: 'M', additions: 1, deletions: 0, isBinary: false }
      ],
      commits: [],
      totalAdditions: 2,
      totalDeletions: 1
    }

    const { api } = createInMemoryWikiApi(
      {
        recentWorkspaces: ['C:/repo']
      },
      {
        workspaces: {
          'C:/repo': {
            'docs/alpha.md': '# Alpha\n',
            'docs/beta.md': '# Beta\n'
          }
        },
        git: {
          status: vi.fn(async (ws) => ({
            ...createEmptyGitStatus(true, ws),
            branch: 'feat/compare'
          })),
          compareRefs: vi.fn(async (): Promise<GitCompareRefList> => ({
            defaultBaseRef: 'main',
            currentRef: 'feat/compare',
            worktrees: [],
            localBranches: [
              { id: 'local:main', kind: 'local-branch', ref: 'main', displayName: 'main', isCurrent: false },
              {
                id: 'local:feat/compare',
                kind: 'local-branch',
                ref: 'feat/compare',
                displayName: 'feat/compare',
                isCurrent: true
              }
            ],
            remoteBranches: []
          })),
          compareSummary: vi.fn(async () => summary),
          diff: vi.fn(async (_ws, req) => ({
            path: req.path,
            status: req.status,
            isBinary: false,
            isTruncated: false,
            existsInWorkspace: true,
            rawPatch: [
              `diff --git a/${req.path} b/${req.path}`,
              `--- a/${req.path}`,
              `+++ b/${req.path}`,
              '@@ -1,2 +1,2 @@',
              ' # Title',
              '-old line',
              '+new line'
            ].join('\n')
          }))
        }
      }
    )
    window.wikiApi = api

    render(<App />)

    await waitFor(() => {
      expect(screen.getByText('repo')).toBeInTheDocument()
    })
    await clickActivityBarButton(user, 'Compare')

    const comparePanel = screen.getByRole('region', { name: '브랜치 비교' })
    const alphaRow = await within(comparePanel).findByRole('button', { name: /alpha\.md/ })
    await user.click(alphaRow)

    const primaryPane = screen.getByTestId('pane-primary')
    await waitFor(() => {
      expect(within(primaryPane).getByTestId('diff-side-by-side')).toBeInTheDocument()
    })

    const spanSpy = vi.spyOn(diffSyntaxHighlight, 'getDiffLineSyntaxSpans')

    // 1. Typing in Compare file filter (keeping both files at 1 / 2)
    const filterInput = within(comparePanel).getByRole('textbox', { name: '변경 파일 필터' })
    await user.type(filterInput, 'docs/')
    expect(spanSpy).not.toHaveBeenCalled()

    // 2. Collapsing and expanding folder in Compare tree
    const folderBtn = within(comparePanel).getByRole('button', { name: /docs/ })
    await user.click(folderBtn)
    await user.click(folderBtn)
    expect(spanSpy).not.toHaveBeenCalled()

    // 3. Switching Compare subtabs (Files -> Commits -> Files)
    await user.click(within(comparePanel).getByRole('tab', { name: 'Commits (0)' }))
    await user.click(within(comparePanel).getByRole('tab', { name: 'Files (2)' }))
    expect(spanSpy).not.toHaveBeenCalled()

    // 4. Resizing left sidebar via SidebarResizer
    const sidebarResizer = screen.getByRole('separator', { name: '왼쪽 사이드바 너비 조절' })
    sidebarResizer.focus()
    await user.keyboard('{ArrowRight}{ArrowRight}')
    expect(spanSpy).not.toHaveBeenCalled()

    spanSpy.mockRestore()
  })

  it('revisits cached branch-compare files via click and ↑/↓ with 0 git.diff calls and no loading flicker, evicts LRU over 40 entries, clears on workspace switch, and keeps working-tree diffs fresh', async () => {
    const user = userEvent.setup()
    const files = Array.from({ length: 41 }, (_, i) => ({
      path: `docs/file-${String(i).padStart(2, '0')}.md`,
      status: 'M' as const,
      additions: 1,
      deletions: 1,
      isBinary: false
    }))
    const summary: GitCompareSummary = {
      baseRef: 'main',
      compareRef: 'feat/compare',
      mode: 'three-dot',
      mergeBaseHash: '1111111',
      totalAdditions: 41,
      totalDeletions: 41,
      files,
      commits: []
    }

    let unstagedRev = 1
    let currentWs = 'C:/repo-a'
    const diffMock = vi.fn(async (_ws: string, req: { kind: string; path: string; status: 'M' | 'A' | 'D' | 'R' | 'C' | 'U' | '?' }) => ({
      path: req.path,
      status: req.status,
      isBinary: false,
      isTruncated: false,
      existsInWorkspace: true,
      rawPatch:
        req.kind === 'unstaged'
          ? `diff --git a/${req.path} b/${req.path}\n--- a/${req.path}\n+++ b/${req.path}\n@@ -1 +1 @@\n-old\n+rev-${unstagedRev}`
          : `diff --git a/${req.path} b/${req.path}\n--- a/${req.path}\n+++ b/${req.path}\n@@ -1 +1 @@\n-old\n+new-${req.path}`
    }))

    const { api } = createInMemoryWikiApi(
      { recentWorkspaces: ['C:/repo-a', 'C:/repo-b'] },
      {
        selectedFolder: 'C:/repo-a',
        workspaces: {
          'C:/repo-a': {
            'docs/file-00.md': '# 00\n',
            'working.md': '# working\n'
          },
          'C:/repo-b': {
            'README.md': '# B\n'
          }
        },
        git: {
          status: vi.fn(async (ws) => {
            currentWs = ws
            return {
              ...createEmptyGitStatus(true, ws),
              branch: 'feat/compare',
              unstaged: ws.includes('repo-a') ? [{ path: 'working.md', status: 'M' as const }] : []
            }
          }),
          compareRefs: vi.fn(async (): Promise<GitCompareRefList> => ({
            defaultBaseRef: 'main',
            currentRef: 'feat/compare',
            worktrees: [],
            localBranches: [
              { id: 'local:main', kind: 'local-branch', ref: 'main', displayName: 'main', isCurrent: false },
              {
                id: 'local:feat/compare',
                kind: 'local-branch',
                ref: 'feat/compare',
                displayName: 'feat/compare',
                isCurrent: true
              }
            ],
            remoteBranches: []
          })),
          compareSummary: vi.fn(async () => summary),
          diff: diffMock
        }
      }
    )
    window.wikiApi = api

    const { container } = render(<App />)
    await waitFor(() => {
      expect(screen.getByText('repo-a')).toBeInTheDocument()
    })

    await clickActivityBarButton(user, 'Compare')
    const comparePanel = screen.getByRole('region', { name: '브랜치 비교' })

    // 1. Open file-00.md, then navigate ↓ to file-01.md
    await user.click(await within(comparePanel).findByRole('button', { name: /file-00\.md/ }))
    const primaryPane = screen.getByTestId('pane-primary')
    await within(primaryPane).findByText(matchDiffLineText('new-docs/file-00.md'))
    expect(diffMock).toHaveBeenCalledTimes(1)

    await user.click(within(primaryPane).getByRole('button', { name: '다음 파일' }))
    await within(primaryPane).findByText(matchDiffLineText('new-docs/file-01.md'))
    expect(diffMock).toHaveBeenCalledTimes(2)

    // 2. Navigate ↑ back to file-00.md -> 0 extra git.diff calls and no loading screen
    let sawLoadingOnRevisit = false
    const observer = new MutationObserver(() => {
      if (primaryPane.textContent?.includes('Diff 불러오는 중...')) {
        sawLoadingOnRevisit = true
      }
    })
    observer.observe(primaryPane, { childList: true, subtree: true, characterData: true })

    await user.click(within(primaryPane).getByRole('button', { name: '이전 파일' }))
    await within(primaryPane).findByText(matchDiffLineText('new-docs/file-00.md'))
    observer.disconnect()

    expect(sawLoadingOnRevisit).toBe(false)
    expect(diffMock).toHaveBeenCalledTimes(2)

    // 3. Navigate ↓ through file-01 .. file-40 -> 41st file evicts file-00 (oldest non-open)
    for (let i = 1; i < 41; i++) {
      await user.click(within(primaryPane).getByRole('button', { name: '다음 파일' }))
      await within(primaryPane).findByText(
        matchDiffLineText(`new-docs/file-${String(i).padStart(2, '0')}.md`)
      )
    }
    expect(diffMock).toHaveBeenCalledTimes(41)

    // Revisit file-01 -> still cached (0 calls)
    await user.click(await within(comparePanel).findByRole('button', { name: /file-01\.md/ }))
    await within(primaryPane).findByText(matchDiffLineText('new-docs/file-01.md'))
    expect(diffMock).toHaveBeenCalledTimes(41)

    // Revisit file-00 -> was evicted -> calls git.diff (42 calls)
    await user.click(await within(comparePanel).findByRole('button', { name: /file-00\.md/ }))
    await within(primaryPane).findByText(matchDiffLineText('new-docs/file-00.md'))
    expect(diffMock).toHaveBeenCalledTimes(42)

    // 4. Switch workspace to repo-b and back to repo-a -> cache cleared
    await switchWorkspaceFromView(user, /^repo-b$/)
    await waitFor(() => {
      expect(currentWs).toContain('repo-b')
    })
    await switchWorkspaceFromView(user, /^repo-a$/)
    await waitFor(() => {
      expect(currentWs).toContain('repo-a')
    })
    await clickActivityBarButton(user, 'Compare')
    await user.click(await within(screen.getByRole('region', { name: '브랜치 비교' })).findByRole('button', { name: /file-01\.md/ }))
    await within(screen.getByTestId('pane-primary')).findByText(matchDiffLineText('new-docs/file-01.md'))
    expect(diffMock).toHaveBeenCalledTimes(43)

    // 5. Working-tree (unstaged) diff stays fresh on re-open
    await clickActivityBarButton(user, 'Git')
    const gitRegion = screen.getByRole('region', { name: 'Git 소스 제어' })
    await user.click(await within(gitRegion).findByText('working.md'))
    await within(screen.getByTestId('pane-primary')).findByText(matchDiffLineText('rev-1'))
    expect(diffMock).toHaveBeenCalledTimes(44)

    unstagedRev = 2
    await user.click(await within(gitRegion).findByText('working.md'))
    await within(screen.getByTestId('pane-primary')).findByText(matchDiffLineText('rev-2'))
    expect(diffMock).toHaveBeenCalledTimes(45)

    void container
  }, 15000)

  it('persists adjusted side-by-side diff split ratio when navigating between files in Compare view', async () => {
    const user = userEvent.setup()

    const { api } = createInMemoryWikiApi(
      { recentWorkspaces: ['C:/repo'] },
      {
        workspaces: {
          'C:/repo': {
            'a.md': '# A\n',
            'b.md': '# B\n'
          }
        },
        git: {
          status: vi.fn(async () => ({
            ...createEmptyGitStatus(true, 'C:/repo'),
            branch: 'feat/ratio'
          })),
          compareRefs: vi.fn(async (): Promise<GitCompareRefList> => ({
            defaultBaseRef: 'main',
            currentRef: 'feat/ratio',
            worktrees: [],
            localBranches: [
              { id: 'local:main', kind: 'local-branch', ref: 'main', displayName: 'main' },
              {
                id: 'local:feat/ratio',
                kind: 'local-branch',
                ref: 'feat/ratio',
                displayName: 'feat/ratio',
                isCurrent: true
              }
            ],
            remoteBranches: []
          })),
          compareSummary: vi.fn(async (_ws, req): Promise<GitCompareSummary> => ({
            baseRef: req.baseRef,
            compareRef: req.compareRef,
            mode: req.mode,
            mergeBaseHash: '0000000',
            totalAdditions: 2,
            totalDeletions: 2,
            commits: [],
            files: [
              { path: 'a.md', status: 'M', additions: 1, deletions: 1, isBinary: false },
              { path: 'b.md', status: 'M', additions: 1, deletions: 1, isBinary: false }
            ]
          })),
          diff: vi.fn(async (_ws, req: GitDiffRequest) => ({
            path: req.path,
            status: req.status,
            isBinary: false,
            isTruncated: false,
            existsInWorkspace: true,
            rawPatch: [
              `diff --git a/${req.path} b/${req.path}`,
              `--- a/${req.path}`,
              `+++ b/${req.path}`,
              '@@ -1,1 +1,1 @@',
              `-old-${req.path}`,
              `+new-${req.path}`
            ].join('\n')
          }))
        }
      }
    )
    window.wikiApi = api

    render(<App />)
    await waitFor(() => {
      expect(screen.getByText('repo')).toBeInTheDocument()
    })

    await clickActivityBarButton(user, 'Compare')
    const comparePanel = screen.getByRole('region', { name: '브랜치 비교' })
    await user.click(await within(comparePanel).findByRole('button', { name: /a\.md/ }))

    const primaryPane = screen.getByTestId('pane-primary')
    await within(primaryPane).findByText(matchDiffLineText('new-a.md'))

    const resizer = within(primaryPane).getByRole('separator', { name: 'Diff 좌우 비교 비율 조절' })
    expect(resizer).toHaveAttribute('aria-valuenow', '50')

    fireEvent.keyDown(resizer, { key: 'ArrowRight' })
    fireEvent.keyDown(resizer, { key: 'ArrowRight' })
    expect(resizer).toHaveAttribute('aria-valuenow', '60')

    // Navigate to next file (b.md) and confirm 60% ratio is preserved
    await user.click(within(primaryPane).getByRole('button', { name: '다음 파일' }))
    await within(primaryPane).findByText(matchDiffLineText('new-b.md'))

    const nextResizer = within(primaryPane).getByRole('separator', {
      name: 'Diff 좌우 비교 비율 조절'
    })
    expect(nextResizer).toHaveAttribute('aria-valuenow', '60')
  })
})
