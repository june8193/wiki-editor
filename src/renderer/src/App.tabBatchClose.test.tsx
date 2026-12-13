// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from './App'
import {
  createInMemoryWikiApi,
  setRawEditorText,
  triggerMenuCommand
} from './test/inMemoryWikiHarness'
import {
  detachTabViaContextMenu,
  registerMultiWindowLifecycle
} from './test/multiWindowTestHelpers'

vi.mock('mermaid', async () => (await import('./test/appTestHelpers')).createMermaidMockState().module)

beforeEach(() => {
  document.documentElement.removeAttribute('data-theme')
  vi.useRealTimers()
})

afterEach(() => {
  vi.restoreAllMocks()
})

async function openTabContextMenu(tabList: HTMLElement, tabPattern: RegExp): Promise<HTMLElement> {
  const tab = within(tabList).getByRole('tab', { name: tabPattern })
  fireEvent.contextMenu(tab)
  return within(tabList).findByRole('menu', { name: '탭 작업 메뉴' })
}

describe('Tab context menu batch close', () => {
  const { createHarness } = registerMultiWindowLifecycle()

  it('disables "다른 탭 모두 닫기" for 1 tab, closes other tabs in target pane when multiple tabs exist, and preserves opposite pane on "모든 탭 닫기" in split mode', async () => {
    const user = userEvent.setup()
    const { api, emitMenuCommand } = createInMemoryWikiApi(
      { autoSave: false },
      {
        selectedFolder: 'C:\\wiki\\batch',
        workspaces: {
          'C:\\wiki\\batch': {
            'a.md': '# A',
            'b.md': '# B',
            'c.md': '# C',
            'd.md': '# D'
          }
        }
      }
    )
    window.wikiApi = api

    render(<App />)
    await triggerMenuCommand(emitMenuCommand, 'open-folder')

    await user.click(await screen.findByText('a.md'))
    const primaryTabList = screen.getByRole('tablist', { name: '주 탭 목록' })
    await within(primaryTabList).findByRole('tab', { name: /a\.md/i })

    // (a) 1 tab: '다른 탭 모두 닫기' is disabled, '모든 탭 닫기' has is-danger
    let menu = await openTabContextMenu(primaryTabList, /a\.md/i)
    const closeOthersDisabled = within(menu).getByRole('menuitem', { name: '다른 탭 모두 닫기' })
    expect(closeOthersDisabled).toBeDisabled()
    const closeAllItem = within(menu).getByRole('menuitem', { name: '모든 탭 닫기' })
    expect(closeAllItem).toHaveClass('is-danger')
    fireEvent.keyDown(window, { key: 'Escape' })

    // Open b.md, c.md, d.md
    await user.click(screen.getByText('b.md'))
    await user.click(screen.getByText('c.md'))
    await user.click(screen.getByText('d.md'))
    await within(primaryTabList).findByRole('tab', { name: /d\.md/i })

    // Move d.md to split secondary pane
    menu = await openTabContextMenu(primaryTabList, /d\.md/i)
    await user.click(within(menu).getByRole('menuitem', { name: '분할 영역으로 이동' }))
    const secondaryTabList = await screen.findByRole('tablist', { name: '보조 탭 목록' })
    expect(within(secondaryTabList).getByRole('tab', { name: /d\.md/i })).toBeInTheDocument()

    // (a-2) '다른 탭 모두 닫기' on b.md in primary closes a.md and c.md, leaving b.md in primary and d.md untouched in secondary
    menu = await openTabContextMenu(primaryTabList, /b\.md/i)
    const closeOthersEnabled = within(menu).getByRole('menuitem', { name: '다른 탭 모두 닫기' })
    expect(closeOthersEnabled).toBeEnabled()
    await user.click(closeOthersEnabled)

    expect(within(primaryTabList).queryByRole('tab', { name: /a\.md/i })).not.toBeInTheDocument()
    expect(within(primaryTabList).queryByRole('tab', { name: /c\.md/i })).not.toBeInTheDocument()
    expect(within(primaryTabList).getByRole('tab', { name: /b\.md/i })).toBeInTheDocument()
    expect(within(secondaryTabList).getByRole('tab', { name: /d\.md/i })).toBeInTheDocument()

    // (b) '모든 탭 닫기' on primary in split mode promotes secondary (d.md) to primary and collapses split mode
    menu = await openTabContextMenu(primaryTabList, /b\.md/i)
    await user.click(within(menu).getByRole('menuitem', { name: '모든 탭 닫기' }))

    await waitFor(() => {
      expect(screen.queryByRole('tablist', { name: '보조 탭 목록' })).not.toBeInTheDocument()
    })
    expect(
      within(screen.getByRole('tablist', { name: '주 탭 목록' })).getByRole('tab', { name: /d\.md/i })
    ).toBeInTheDocument()
  })

  it('shows a single batch confirm dialog for multiple dirty tabs and handles cancel, discard, and save-all', async () => {
    const user = userEvent.setup()
    const { api, emitMenuCommand, getFilesSnapshot } = createInMemoryWikiApi(
      { autoSave: false },
      {
        selectedFolder: 'C:\\wiki\\dirty-batch',
        workspaces: {
          'C:\\wiki\\dirty-batch': {
            'one.md': '# One',
            'two.md': '# Two',
            'three.md': '# Three'
          }
        }
      }
    )
    window.wikiApi = api

    render(<App />)
    await triggerMenuCommand(emitMenuCommand, 'open-folder')

    await user.click(await screen.findByText('one.md'))
    await user.click(screen.getByText('two.md'))
    await user.click(screen.getByText('three.md'))

    const primaryPane = screen.getByTestId('pane-primary')
    const primaryTabList = screen.getByRole('tablist', { name: '주 탭 목록' })
    await within(primaryTabList).findByRole('tab', { name: /three\.md/i })

    // Make one.md and two.md dirty
    await user.click(within(primaryTabList).getByRole('tab', { name: /one\.md/i }))
    setRawEditorText(within(primaryPane).getByTestId('document-editor'), '# One edited')
    await user.click(within(primaryTabList).getByRole('tab', { name: /two\.md/i }))
    setRawEditorText(within(primaryPane).getByTestId('document-editor'), '# Two edited')

    // 1) '다른 탭 모두 닫기' keeping three.md -> single batch confirm dialog with '모두 저장 후 닫기'
    let menu = await openTabContextMenu(primaryTabList, /three\.md/i)
    await user.click(within(menu).getByRole('menuitem', { name: '다른 탭 모두 닫기' }))

    let dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent('one.md 외 1개')
    expect(within(dialog).getByRole('button', { name: '모두 저장 후 닫기' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: '버리고 닫기' })).toBeInTheDocument()

    // Cancel -> all 3 tabs remain
    await user.click(within(dialog).getByRole('button', { name: '취소' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(within(primaryTabList).getAllByRole('tab')).toHaveLength(3)

    // 2) Trigger again and choose '모두 저장 후 닫기' -> saves both and closes one.md & two.md
    menu = await openTabContextMenu(primaryTabList, /three\.md/i)
    await user.click(within(menu).getByRole('menuitem', { name: '다른 탭 모두 닫기' }))
    dialog = await screen.findByRole('alertdialog')
    await user.click(within(dialog).getByRole('button', { name: '모두 저장 후 닫기' }))

    await waitFor(() => {
      expect(within(primaryTabList).getAllByRole('tab')).toHaveLength(1)
    })
    expect(within(primaryTabList).getByRole('tab', { name: /three\.md/i })).toBeInTheDocument()
    expect(getFilesSnapshot().get('C:/wiki/dirty-batch/one.md')).toBe('# One edited')
    expect(getFilesSnapshot().get('C:/wiki/dirty-batch/two.md')).toBe('# Two edited')

    // 3) Re-open one.md, make three.md & one.md dirty, '모든 탭 닫기' -> '버리고 닫기' discards both and closes all
    await user.click(screen.getByText('one.md'))
    setRawEditorText(within(primaryPane).getByTestId('document-editor'), '# One discarded')
    await user.click(within(primaryTabList).getByRole('tab', { name: /three\.md/i }))
    setRawEditorText(within(primaryPane).getByTestId('document-editor'), '# Three discarded')

    menu = await openTabContextMenu(primaryTabList, /three\.md/i)
    await user.click(within(menu).getByRole('menuitem', { name: '모든 탭 닫기' }))
    dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent('three.md 외 1개')
    await user.click(within(dialog).getByRole('button', { name: '버리고 닫기' }))

    await waitFor(() => {
      expect(within(primaryPane).queryAllByRole('tab')).toHaveLength(0)
    })
    expect(getFilesSnapshot().get('C:/wiki/dirty-batch/one.md')).toBe('# One edited')
    expect(getFilesSnapshot().get('C:/wiki/dirty-batch/three.md')).toBe('# Three')
  })

  it('closes an auxiliary window automatically when "모든 탭 닫기" leaves 0 tabs', async () => {
    const user = userEvent.setup()
    const harness = createHarness(
      { autoSave: false },
      {
        selectedFolder: 'C:\\wiki\\aux-close',
        workspaces: {
          'C:\\wiki\\aux-close': {
            'main.md': '# Main',
            'aux1.md': '# Aux 1',
            'aux2.md': '# Aux 2'
          }
        }
      }
    )

    const mainWin = harness.createWindow({ role: 'main' })
    const mainRendered = render(<App wikiApi={mainWin.api} />)

    await user.click(within(mainRendered.container).getByRole('button', { name: '폴더 열기...' }))
    await user.click(await within(mainRendered.container).findByText('main.md'))
    await user.click(within(mainRendered.container).getByText('aux1.md'))
    await user.click(within(mainRendered.container).getByText('aux2.md'))

    const mainTabList = within(mainRendered.container).getByRole('tablist', { name: '주 탭 목록' })
    await within(mainTabList).findByRole('tab', { name: /aux2\.md/i })

    // Detach aux1.md to auxiliary window
    await detachTabViaContextMenu(user, mainTabList, /aux1\.md/i)
    await waitFor(() => {
      expect(harness.getAuxiliaryWindows(mainWin.windowId)).toHaveLength(1)
    })

    const auxWin = harness.getAuxiliaryWindows(mainWin.windowId)[0]
    const auxRendered = render(<App wikiApi={auxWin.api} />)
    const auxTabList = await within(auxRendered.container).findByRole('tablist', {
      name: '주 탭 목록'
    })
    await within(auxTabList).findByRole('tab', { name: /aux1\.md/i })

    // Run '모든 탭 닫기' in auxiliary window -> 0 tabs left -> auxiliary window closes automatically
    const menu = await openTabContextMenu(auxTabList, /aux1\.md/i)
    await user.click(within(menu).getByRole('menuitem', { name: '모든 탭 닫기' }))

    await waitFor(() => {
      expect(auxWin.isClosed()).toBe(true)
    })
    expect(within(mainTabList).getByRole('tab', { name: /main\.md/i })).toBeInTheDocument()
  })
})
