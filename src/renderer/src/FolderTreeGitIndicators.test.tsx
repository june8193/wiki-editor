import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createEmptyGitStatus, type GitStatus } from '@shared/git'
import { App } from './App'
import { clickActivityBarButton, switchWorkspaceFromView } from './test/appTestHelpers'
import { createInMemoryWikiApi } from './test/inMemoryWikiHarness'

vi.mock('mermaid', async () => (await import('./test/appTestHelpers')).createMermaidMockState().module)

describe('FolderTreeSidebar Git Untracked indicators', () => {
  beforeEach(() => {
    document.documentElement.removeAttribute('data-theme')
    vi.useRealTimers()
  })

  it('renders U badge on untracked files, dot on ancestor folders, preserves active-file styling, and omits indicators on clean/empty folders', async () => {
    const user = userEvent.setup()
    const status: GitStatus = {
      ...createEmptyGitStatus(true, 'C:/wiki'),
      branch: 'main',
      untracked: [{ path: 'docs/sub/new-note.md', status: '?' }]
    }

    const { api } = createInMemoryWikiApi(
      {
        autoSave: false,
        recentWorkspaces: ['C:/wiki']
      },
      {
        workspaces: {
          'C:/wiki': {
            'guide.md': '# Guide',
            'docs/sub/new-note.md': '# New Note',
            'empty-dir/.gitkeep': ''
          }
        },
        git: {
          status: vi.fn(async () => status)
        }
      }
    )
    window.wikiApi = api

    render(<App />)

    const explorer = await screen.findByLabelText('워크스페이스 탐색기')

    // Expand docs -> sub
    const docsItem = await within(explorer).findByRole('treeitem', { name: 'docs' })
    expect(docsItem.querySelector('.tree-row')).toHaveClass('is-git-contains-untracked')
    expect(within(docsItem).getByText('•')).toHaveClass('tree-git-indicator--contains-untracked')
    expect(docsItem.querySelector('.tree-row')).toHaveAttribute('title', expect.stringContaining('Untracked'))
    expect(docsItem).toHaveAttribute('aria-description', expect.stringContaining('Untracked'))

    await user.click(within(docsItem).getByText('docs'))
    const subItem = await within(explorer).findByRole('treeitem', { name: 'sub' })
    expect(subItem.querySelector('.tree-row')).toHaveClass('is-git-contains-untracked')
    expect(within(subItem).getByText('•')).toHaveClass('tree-git-indicator--contains-untracked')

    await user.click(within(subItem).getByText('sub'))
    const newNoteItem = await within(explorer).findByRole('treeitem', { name: 'new-note.md' })
    const newNoteRow = newNoteItem.querySelector('.tree-row')!
    expect(newNoteRow).toHaveClass('is-git-untracked')
    expect(within(newNoteItem).getByText('U')).toHaveClass('tree-git-indicator--untracked')
    expect(newNoteRow).toHaveAttribute('title', expect.stringContaining('Untracked'))
    expect(newNoteItem).toHaveAttribute('aria-description', expect.stringContaining('Untracked'))

    // Open untracked file -> becomes is-active-file while keeping U badge
    await user.click(within(newNoteItem).getByText('new-note.md'))
    expect(newNoteRow).toHaveClass('is-active-file')
    expect(newNoteRow).toHaveClass('is-git-untracked')
    expect(within(newNoteItem).getByText('U')).toBeInTheDocument()

    // Clean file and clean folder have no git decoration
    const guideItem = within(explorer).getByRole('treeitem', { name: 'guide.md' })
    expect(guideItem.querySelector('.tree-row')).not.toHaveClass('is-git-untracked')
    expect(guideItem.querySelector('.tree-git-indicator')).toBeNull()
    expect(guideItem).not.toHaveAttribute('aria-description')

    const emptyDirItem = within(explorer).getByRole('treeitem', { name: 'empty-dir' })
    expect(emptyDirItem.querySelector('.tree-row')).not.toHaveClass('is-git-contains-untracked')
    expect(emptyDirItem.querySelector('.tree-git-indicator')).toBeNull()
    expect(emptyDirItem).not.toHaveAttribute('aria-description')
  })

  it('syncs folder tree indicators immediately on file creation, stage, unstage, commit, and workspace switch', async () => {
    const user = userEvent.setup()
    let untrackedPaths: string[] = []
    let staged: Array<{ path: string; status: 'A' }> = []

    const getWikiStatus = (): GitStatus => ({
      ...createEmptyGitStatus(true, 'C:/wiki'),
      branch: 'main',
      staged,
      untracked: untrackedPaths.map((path) => ({ path, status: '?' as const }))
    })

    const { api } = createInMemoryWikiApi(
      {
        autoSave: false,
        recentWorkspaces: ['C:/wiki', 'C:/plain-notes']
      },
      {
        workspaces: {
          'C:/wiki': {
            'guide.md': '# Guide'
          },
          'C:/plain-notes': {
            'todo.md': '# Todo'
          }
        },
        git: {
          status: vi.fn(async (workspacePath) =>
            workspacePath === 'C:/wiki'
              ? getWikiStatus()
              : createEmptyGitStatus(false, workspacePath)
          ),
          stage: vi.fn(async (_ws, paths) => {
            for (const p of paths) {
              untrackedPaths = untrackedPaths.filter((item) => item !== p)
              staged = [...staged, { path: p, status: 'A' }]
            }
            return getWikiStatus()
          }),
          unstage: vi.fn(async (_ws, paths) => {
            for (const p of paths) {
              staged = staged.filter((item) => item.path !== p)
              untrackedPaths = [...untrackedPaths, p]
            }
            return getWikiStatus()
          }),
          commit: vi.fn(async () => {
            staged = []
            return getWikiStatus()
          })
        }
      }
    )
    window.wikiApi = api

    render(<App />)

    const explorer = await screen.findByLabelText('워크스페이스 탐색기')

    // 1. Create a new file via FolderTreeSidebar -> immediately shows U badge
    untrackedPaths = ['draft.md']
    await user.click(within(explorer).getByRole('button', { name: '새 파일' }))
    const nameInput = within(explorer).getByRole('textbox', { name: '새 파일 이름' })
    await user.type(nameInput, 'draft.md{Enter}')

    const draftItem = await within(explorer).findByRole('treeitem', { name: 'draft.md' })
    await waitFor(() => {
      expect(draftItem.querySelector('.tree-row')).toHaveClass('is-git-untracked')
    })
    expect(within(draftItem).getByText('U')).toBeInTheDocument()

    // 2. Stage in Git panel -> U badge disappears in Explorer
    await clickActivityBarButton(user, 'Git')
    const gitRegion = screen.getByRole('region', { name: 'Git 소스 제어' })
    const draftGitRow = await within(gitRegion).findByText('draft.md')
    await user.click(within(draftGitRow.closest('li')!).getByRole('button', { name: 'draft.md Stage' }))

    await clickActivityBarButton(user, '탐색기')
    const explorerAfterStage = await screen.findByLabelText('워크스페이스 탐색기')
    const draftAfterStage = within(explorerAfterStage).getByRole('treeitem', { name: 'draft.md' })
    expect(draftAfterStage.querySelector('.tree-row')).not.toHaveClass('is-git-untracked')
    expect(draftAfterStage.querySelector('.tree-git-indicator')).toBeNull()

    // 3. Unstage in Git panel -> U badge reappears in Explorer
    await clickActivityBarButton(user, 'Git')
    const gitRegionUnstage = screen.getByRole('region', { name: 'Git 소스 제어' })
    const stagedDraftRow = await within(gitRegionUnstage).findByText('draft.md')
    await user.click(within(stagedDraftRow.closest('li')!).getByRole('button', { name: 'draft.md Unstage' }))

    await clickActivityBarButton(user, '탐색기')
    const explorerAfterUnstage = await screen.findByLabelText('워크스페이스 탐색기')
    const draftAfterUnstage = within(explorerAfterUnstage).getByRole('treeitem', { name: 'draft.md' })
    expect(draftAfterUnstage.querySelector('.tree-row')).toHaveClass('is-git-untracked')
    expect(within(draftAfterUnstage).getByText('U')).toBeInTheDocument()

    // 4. Stage & Commit -> U badge disappears
    await clickActivityBarButton(user, 'Git')
    const gitRegionCommit = screen.getByRole('region', { name: 'Git 소스 제어' })
    const draftCommitRow = await within(gitRegionCommit).findByText('draft.md')
    await user.click(within(draftCommitRow.closest('li')!).getByRole('button', { name: 'draft.md Stage' }))
    const msgInput = within(gitRegionCommit).getByPlaceholderText(/메시지/)
    await user.type(msgInput, 'Add draft')
    await user.click(within(gitRegionCommit).getByRole('button', { name: 'Commit' }))

    await clickActivityBarButton(user, '탐색기')
    const explorerAfterCommit = await screen.findByLabelText('워크스페이스 탐색기')
    expect(within(explorerAfterCommit).getByRole('treeitem', { name: 'draft.md' }).querySelector('.tree-git-indicator')).toBeNull()

    // 5. Switch to non-Git workspace -> no indicators
    await switchWorkspaceFromView(user, /^plain-notes$/)
    const plainExplorer = await screen.findByLabelText('워크스페이스 탐색기')
    const todoItem = await within(plainExplorer).findByRole('treeitem', { name: 'todo.md' })
    expect(todoItem.querySelector('.tree-row')).not.toHaveClass('is-git-untracked')
    expect(todoItem.querySelector('.tree-git-indicator')).toBeNull()
  })

  it('dims ignored files, ignored folders, and expanded descendants, keeps active-file readability, excludes ignored from Git badge, and refreshes after .gitignore save', async () => {
    const user = userEvent.setup()
    let untrackedPaths: string[] = ['temp.log']
    let ignoredPaths: string[] = ['secret.log', 'node_modules/']

    const getWikiStatus = (): GitStatus => ({
      ...createEmptyGitStatus(true, 'C:/wiki'),
      branch: 'main',
      untracked: untrackedPaths.map((path) => ({ path, status: '?' as const })),
      ignored: ignoredPaths
    })

    const { api } = createInMemoryWikiApi(
      {
        autoSave: false,
        recentWorkspaces: ['C:/wiki']
      },
      {
        workspaces: {
          'C:/wiki': {
            '.gitignore': 'secret.log\nnode_modules/\n',
            'secret.log': 'secret',
            'temp.log': 'temp',
            'node_modules/pkg/index.js': 'export {}'
          }
        },
        git: {
          status: vi.fn(async () => getWikiStatus())
        }
      }
    )
    window.wikiApi = api

    render(<App />)

    const explorer = await screen.findByLabelText('워크스페이스 탐색기')

    // Activity Bar Git badge counts only untracked (1), excluding ignored (2)
    const gitButton = screen.getByRole('button', { name: /Git/ })
    expect(within(gitButton).getByText('1')).toBeInTheDocument()

    // Ignored file has is-git-ignored, tooltip, aria-description, and no U/dot badge
    const secretItem = await within(explorer).findByRole('treeitem', { name: 'secret.log' })
    const secretRow = secretItem.querySelector('.tree-row')!
    expect(secretRow).toHaveClass('is-git-ignored')
    expect(secretRow).toHaveAttribute('title', expect.stringContaining('Ignored'))
    expect(secretItem).toHaveAttribute('aria-description', expect.stringContaining('Ignored'))
    expect(secretItem.querySelector('.tree-git-indicator')).toBeNull()

    // Clicking ignored file makes it active while preserving is-git-ignored
    await user.click(within(secretItem).getByText('secret.log'))
    expect(secretRow).toHaveClass('is-active-file')
    expect(secretRow).toHaveClass('is-git-ignored')

    // Expanding ignored folder dims all descendants
    const nodeModulesItem = within(explorer).getByRole('treeitem', { name: 'node_modules' })
    expect(nodeModulesItem.querySelector('.tree-row')).toHaveClass('is-git-ignored')
    await user.click(within(nodeModulesItem).getByText('node_modules'))

    const pkgItem = await within(explorer).findByRole('treeitem', { name: 'pkg' })
    expect(pkgItem.querySelector('.tree-row')).toHaveClass('is-git-ignored')
    await user.click(within(pkgItem).getByText('pkg'))

    const indexItem = await within(explorer).findByRole('treeitem', { name: 'index.js' })
    expect(indexItem.querySelector('.tree-row')).toHaveClass('is-git-ignored')
    expect(indexItem.querySelector('.tree-git-indicator')).toBeNull()

    // temp.log starts as untracked, then becomes ignored after editing & saving .gitignore
    const tempItem = within(explorer).getByRole('treeitem', { name: 'temp.log' })
    expect(tempItem.querySelector('.tree-row')).toHaveClass('is-git-untracked')

    const gitignoreItem = within(explorer).getByRole('treeitem', { name: '.gitignore' })
    await user.click(within(gitignoreItem).getByText('.gitignore'))

    untrackedPaths = []
    ignoredPaths = ['secret.log', 'temp.log', 'node_modules/']

    const editorTextbox = await screen.findByRole('textbox')
    await user.click(editorTextbox)
    await user.keyboard('{End}{Enter}*.log')
    await user.click(screen.getByRole('button', { name: '저장' }))

    await waitFor(() => {
      expect(tempItem.querySelector('.tree-row')).toHaveClass('is-git-ignored')
    })
    expect(tempItem.querySelector('.tree-row')).not.toHaveClass('is-git-untracked')
    expect(tempItem.querySelector('.tree-git-indicator')).toBeNull()
    expect(within(gitButton).queryByText('1')).toBeNull()
  })
})
