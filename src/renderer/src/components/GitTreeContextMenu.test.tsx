// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GitTreeContextMenu, type GitTreeContextMenuTarget } from './GitTreeContextMenu'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('GitTreeContextMenu', () => {
  it('renders file menu items, triggers pinned diff open and path copy callbacks, and closes', async () => {
    const user = userEvent.setup()
    const onOpenPinnedDiff = vi.fn()
    const onCopyPath = vi.fn()
    const onClose = vi.fn()
    const target: GitTreeContextMenuTarget = {
      kind: 'file',
      repoRelativePath: 'docs/guide.md',
      x: 40,
      y: 60,
      onOpenPinnedDiff
    }

    render(
      <GitTreeContextMenu
        target={target}
        onClose={onClose}
        onCopyPath={onCopyPath}
      />
    )

    const menu = screen.getByRole('menu')
    expect(menu).toHaveAttribute('popover', 'auto')
    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      '새 탭에서 Diff 열기',
      '상대 경로 복사',
      '절대 경로 복사'
    ])
    expect(within(menu).getByRole('separator')).toBeInTheDocument()

    await user.click(within(menu).getByRole('menuitem', { name: '새 탭에서 Diff 열기' }))
    expect(onOpenPinnedDiff).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledTimes(1)

    await user.click(within(menu).getByRole('menuitem', { name: '상대 경로 복사' }))
    expect(onCopyPath).toHaveBeenCalledWith('docs/guide.md', 'relative')

    await user.click(within(menu).getByRole('menuitem', { name: '절대 경로 복사' }))
    expect(onCopyPath).toHaveBeenCalledWith('docs/guide.md', 'absolute')
  })

  it('renders only path copy items for directory targets (including compressed a/b/c paths)', () => {
    const target: GitTreeContextMenuTarget = {
      kind: 'dir',
      repoRelativePath: 'a/b/c',
      x: 30,
      y: 50
    }

    render(
      <GitTreeContextMenu
        target={target}
        onClose={vi.fn()}
        onCopyPath={vi.fn()}
      />
    )

    const menu = screen.getByRole('menu')
    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      '상대 경로 복사',
      '절대 경로 복사'
    ])
    expect(within(menu).queryByRole('separator')).not.toBeInTheDocument()
  })

  it('closes on Escape key via popover light-dismiss', () => {
    const onClose = vi.fn()
    render(
      <div>
        <div data-testid="outside">outside</div>
        <GitTreeContextMenu
          target={{ kind: 'dir', repoRelativePath: 'docs', x: 20, y: 20 }}
          onClose={onClose}
          onCopyPath={vi.fn()}
        />
      </div>
    )

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('dismisses on outside mousedown via popover light-dismiss', () => {
    const onClose = vi.fn()
    render(
      <div>
        <div data-testid="outside">outside</div>
        <GitTreeContextMenu
          target={{ kind: 'dir', repoRelativePath: 'docs', x: 20, y: 20 }}
          onClose={onClose}
          onCopyPath={vi.fn()}
        />
      </div>
    )

    fireEvent.mouseDown(screen.getByTestId('outside'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('anchors the popover to a 0x0 fixed point element at the click coordinates without manual clamping', () => {
    const showPopoverSpy = vi.spyOn(HTMLElement.prototype, 'showPopover')
    render(
      <GitTreeContextMenu
        target={{ kind: 'dir', repoRelativePath: 'docs', x: 280, y: 180 }}
        onClose={vi.fn()}
        onCopyPath={vi.fn()}
      />
    )

    const menu = screen.getByRole('menu')
    const anchor = menu.previousElementSibling as HTMLElement | null
    expect(anchor).toHaveClass('popover-point-anchor')
    expect(anchor?.style.left).toBe('280px')
    expect(anchor?.style.top).toBe('180px')
    expect(showPopoverSpy).toHaveBeenCalledWith({ source: anchor })
    expect(menu).toHaveClass('anchored-popover--point')
  })
})
