import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { TitleBar, type TitleBarMenuGroup } from './TitleBar'

afterEach(() => {
  cleanup()
})

function createMenus(overrides?: {
  onOpenFolder?: () => void
  onQuit?: () => void
  onToggleTheme?: () => void
  onShowVersion?: () => void
}): TitleBarMenuGroup[] {
  return [
    {
      id: 'file',
      label: 'File',
      items: [
        {
          kind: 'item',
          id: 'open-folder',
          label: '폴더 열기...',
          shortcut: 'Ctrl+O',
          onSelect: overrides?.onOpenFolder ?? vi.fn()
        },
        { kind: 'separator', id: 'file-sep' },
        {
          kind: 'item',
          id: 'quit',
          label: 'Quit',
          onSelect: overrides?.onQuit ?? vi.fn()
        }
      ]
    },
    {
      id: 'settings',
      label: 'Settings',
      items: [
        {
          kind: 'item',
          id: 'toggle-theme',
          label: '테마 전환',
          onSelect: overrides?.onToggleTheme ?? vi.fn()
        }
      ]
    },
    {
      id: 'help',
      label: 'Help',
      items: [
        {
          kind: 'item',
          id: 'version',
          label: 'Version',
          onSelect: overrides?.onShowVersion ?? vi.fn()
        }
      ]
    }
  ]
}

describe('TitleBar', () => {
  it('renders centered title without menubar when menus are omitted (auxiliary window)', () => {
    const { container } = render(<TitleBar title="notes.md - my-wiki - Wiki Editor v1.9.0" />)

    const titleText = screen.getByText('notes.md - my-wiki - Wiki Editor v1.9.0')
    expect(titleText).toBeInTheDocument()
    expect(titleText).toHaveClass('app-titlebar-title-text')
    expect(container.querySelector('.app-titlebar-title')).toContainElement(titleText)
    expect(screen.queryByRole('menubar')).not.toBeInTheDocument()
  })

  it('opens menu dropdown on click, invokes item callback, and closes dropdown', () => {
    const onOpenFolder = vi.fn()
    render(<TitleBar title="Wiki Editor v1.9.0" menus={createMenus({ onOpenFolder })} />)

    const fileTrigger = screen.getByRole('menuitem', { name: 'File' })
    expect(fileTrigger).toHaveAttribute('aria-expanded', 'false')

    fireEvent.click(fileTrigger)
    expect(fileTrigger).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('menu')).toBeInTheDocument()
    expect(screen.getByText('Ctrl+O')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('menuitem', { name: /폴더 열기/ }))
    expect(onOpenFolder).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(fileTrigger).toHaveAttribute('aria-expanded', 'false')
  })

  it('switches open menu on hover only while a menu is already open', () => {
    render(<TitleBar title="Wiki Editor v1.9.0" menus={createMenus()} />)

    const fileTrigger = screen.getByRole('menuitem', { name: 'File' })
    const settingsTrigger = screen.getByRole('menuitem', { name: 'Settings' })

    // Hovering while closed should not open
    fireEvent.mouseEnter(settingsTrigger)
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()

    // Open File, then hover Settings -> switches to Settings
    fireEvent.click(fileTrigger)
    expect(screen.getByRole('menuitem', { name: /폴더 열기/ })).toBeInTheDocument()

    fireEvent.mouseEnter(settingsTrigger)
    expect(screen.queryByRole('menuitem', { name: /폴더 열기/ })).not.toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: '테마 전환' })).toBeInTheDocument()
  })

  it('supports keyboard navigation (ArrowDown, ArrowRight, Enter, Escape)', () => {
    const onToggleTheme = vi.fn()
    render(<TitleBar title="Wiki Editor v1.9.0" menus={createMenus({ onToggleTheme })} />)

    const fileTrigger = screen.getByRole('menuitem', { name: 'File' })
    fileTrigger.focus()
    fireEvent.click(fileTrigger)

    const menuBar = screen.getByRole('menubar')
    fireEvent.keyDown(menuBar, { key: 'ArrowRight' })
    expect(screen.getByRole('menuitem', { name: '테마 전환' })).toBeInTheDocument()

    fireEvent.keyDown(menuBar, { key: 'ArrowDown' })
    const themeItem = screen.getByRole('menuitem', { name: '테마 전환' })
    expect(document.activeElement).toBe(themeItem)

    fireEvent.keyDown(menuBar, { key: 'Enter' })
    expect(onToggleTheme).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()

    // Escape closes and restores focus to trigger
    const helpTrigger = screen.getByRole('menuitem', { name: 'Help' })
    fireEvent.click(helpTrigger)
    expect(screen.getByRole('menu')).toBeInTheDocument()
    fireEvent.keyDown(menuBar, { key: 'Escape' })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(document.activeElement).toBe(helpTrigger)
  })

  it('closes open dropdown on outside pointerdown or window blur', () => {
    render(
      <div>
        <TitleBar title="Wiki Editor v1.9.0" menus={createMenus()} />
        <button type="button">outside</button>
      </div>
    )

    fireEvent.click(screen.getByRole('menuitem', { name: 'File' }))
    expect(screen.getByRole('menu')).toBeInTheDocument()

    fireEvent.pointerDown(screen.getByRole('button', { name: 'outside' }))
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('menuitem', { name: 'Settings' }))
    expect(screen.getByRole('menu')).toBeInTheDocument()

    fireEvent(window, new Event('blur'))
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('disables menu triggers and closes open dropdown when isMenuDisabled becomes true', () => {
    const { rerender } = render(
      <TitleBar title="Wiki Editor v1.9.0" menus={createMenus()} isMenuDisabled={false} />
    )

    const fileTrigger = screen.getByRole('menuitem', { name: 'File' })
    fireEvent.click(fileTrigger)
    expect(screen.getByRole('menu')).toBeInTheDocument()

    rerender(<TitleBar title="Wiki Editor v1.9.0" menus={createMenus()} isMenuDisabled={true} />)
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(fileTrigger).toBeDisabled()
  })

  it('renders title overlay before menubar in DOM order so no-drag menu triggers stay clickable', () => {
    const { container } = render(<TitleBar title="Wiki Editor v1.9.0" menus={createMenus()} />)

    const titleEl = container.querySelector('.app-titlebar-title')
    const menuBarEl = screen.getByRole('menubar')
    expect(titleEl).not.toBeNull()
    expect(
      Boolean(titleEl!.compareDocumentPosition(menuBarEl) & Node.DOCUMENT_POSITION_FOLLOWING)
    ).toBe(true)
  })

  it('applies is-macos class on .app-titlebar only when isMacOS is true', () => {
    const { container, rerender } = render(
      <TitleBar title="Wiki Editor v1.9.0" menus={createMenus()} isMacOS={true} />
    )
    expect(container.querySelector('.app-titlebar')).toHaveClass('is-macos')

    rerender(<TitleBar title="Wiki Editor v1.9.0" menus={createMenus()} isMacOS={false} />)
    expect(container.querySelector('.app-titlebar')).not.toHaveClass('is-macos')
  })

  it('uses roving tabindex (0/-1) as a single Tab stop and navigates closed triggers with ArrowLeft/ArrowRight', () => {
    render(<TitleBar title="Wiki Editor v1.9.0" menus={createMenus()} />)

    const fileTrigger = screen.getByRole('menuitem', { name: 'File' })
    const settingsTrigger = screen.getByRole('menuitem', { name: 'Settings' })
    const helpTrigger = screen.getByRole('menuitem', { name: 'Help' })

    expect(fileTrigger).toHaveAttribute('tabindex', '0')
    expect(settingsTrigger).toHaveAttribute('tabindex', '-1')
    expect(helpTrigger).toHaveAttribute('tabindex', '-1')

    const menuBar = screen.getByRole('menubar')
    fileTrigger.focus()

    // ArrowLeft wraps to Help without opening
    fireEvent.keyDown(menuBar, { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(helpTrigger)
    expect(helpTrigger).toHaveAttribute('tabindex', '0')
    expect(fileTrigger).toHaveAttribute('tabindex', '-1')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()

    // ArrowRight wraps back to File without opening
    fireEvent.keyDown(menuBar, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(fileTrigger)
    expect(fileTrigger).toHaveAttribute('tabindex', '0')
    expect(helpTrigger).toHaveAttribute('tabindex', '-1')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('opens dropdown as popover="auto" via showPopover({ source }) and marks instant switch on hover/arrow switch', () => {
    const showPopoverSpy = vi.spyOn(HTMLElement.prototype, 'showPopover')
    render(<TitleBar title="Wiki Editor v1.9.0" menus={createMenus()} />)

    const fileTrigger = screen.getByRole('menuitem', { name: 'File' })
    const settingsTrigger = screen.getByRole('menuitem', { name: 'Settings' })
    const helpTrigger = screen.getByRole('menuitem', { name: 'Help' })

    fireEvent.click(fileTrigger)
    const fileMenu = screen.getByRole('menu', { name: 'File' })
    expect(fileMenu).toHaveAttribute('popover', 'auto')
    expect(fileMenu).not.toHaveAttribute('data-instant-switch')
    expect(showPopoverSpy).toHaveBeenLastCalledWith({ source: fileTrigger })

    // Hover switch while open sets instant switch and moves roving tabindex
    fireEvent.mouseEnter(settingsTrigger)
    const settingsMenu = screen.getByRole('menu', { name: 'Settings' })
    expect(settingsMenu).toHaveAttribute('popover', 'auto')
    expect(settingsMenu).toHaveAttribute('data-instant-switch')
    expect(settingsTrigger).toHaveAttribute('tabindex', '0')
    expect(fileTrigger).toHaveAttribute('tabindex', '-1')
    expect(showPopoverSpy).toHaveBeenLastCalledWith({ source: settingsTrigger })

    // ArrowRight switch while open keeps instant switch active
    fireEvent.keyDown(screen.getByRole('menubar'), { key: 'ArrowRight' })
    const helpMenu = screen.getByRole('menu', { name: 'Help' })
    expect(helpMenu).toHaveAttribute('data-instant-switch')
    expect(helpTrigger).toHaveAttribute('tabindex', '0')
    expect(document.activeElement).toBe(helpTrigger)
  })

  it('supports ArrowDown/ArrowUp/Home/End entry and item navigation and closes on Tab exit', () => {
    render(<TitleBar title="Wiki Editor v1.9.0" menus={createMenus()} />)

    const menuBar = screen.getByRole('menubar')
    const fileTrigger = screen.getByRole('menuitem', { name: 'File' })
    fileTrigger.focus()

    // ArrowDown on closed trigger opens and focuses first item
    fireEvent.keyDown(menuBar, { key: 'ArrowDown' })
    const openItem = screen.getByRole('menuitem', { name: /폴더 열기/ })
    const quitItem = screen.getByRole('menuitem', { name: 'Quit' })
    expect(document.activeElement).toBe(openItem)

    // ArrowUp wraps to last item
    fireEvent.keyDown(menuBar, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(quitItem)

    // Home jumps to first, End jumps to last
    fireEvent.keyDown(menuBar, { key: 'Home' })
    expect(document.activeElement).toBe(openItem)
    fireEvent.keyDown(menuBar, { key: 'End' })
    expect(document.activeElement).toBe(quitItem)

    // Tab closes the open menu and restores focus to trigger before native Tab leaves the menubar
    fireEvent.keyDown(menuBar, { key: 'Tab' })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(document.activeElement).toBe(fileTrigger)

    // End on closed trigger opens and focuses last item
    fileTrigger.focus()
    fireEvent.keyDown(menuBar, { key: 'End' })
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Quit' }))

    // Home on closed trigger opens and focuses first item (after closing with Tab)
    fireEvent.keyDown(menuBar, { key: 'Tab' })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    fileTrigger.focus()
    fireEvent.keyDown(menuBar, { key: 'Home' })
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: /폴더 열기/ }))
  })
})
