import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { SymbolPaletteScopeInfo } from '../stores/PaneNavigationCoordinator'
import { SymbolSearchPalette } from './SymbolSearchPalette'

const WORKING_TREE_SCOPE: SymbolPaletteScopeInfo = {
  workspaceRootPath: 'C:/wiki',
  scope: { kind: 'working-tree' },
  scopeLabel: '워킹트리',
  currentFilePath: 'src/main.ts',
  changedFilePaths: new Set()
}

describe('SymbolSearchPalette', () => {
  it('renders native <dialog> via showModal() with closedby="any", no redundant ARIA, and closes on Escape or outside click', () => {
    const onClose = vi.fn()
    render(
      <SymbolSearchPalette
        isOpen
        scopeInfo={WORKING_TREE_SCOPE}
        searchSymbols={vi.fn(async () => [])}
        onSelectMatch={vi.fn()}
        onClose={onClose}
      />
    )

    const palette = screen.getByRole('dialog', { name: '심볼 검색 팔레트' })
    expect(palette.tagName).toBe('DIALOG')
    expect((palette as HTMLDialogElement).open).toBe(true)
    expect(palette).not.toHaveAttribute('role')
    expect(palette).not.toHaveAttribute('aria-modal')
    expect(palette).toHaveAttribute('closedby', 'any')

    const input = screen.getByRole('textbox', { name: '심볼 이름 검색' })
    expect(input).toHaveFocus()

    // Escape during IME composition does not close the palette
    fireEvent.compositionStart(input)
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.compositionEnd(input)

    // Escape after composition ends closes the palette
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)

    // Outside click (light dismiss) closes the palette; inside click does not
    fireEvent.click(palette, { clientX: 0, clientY: 0 })
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.click(palette, { clientX: -10, clientY: -10 })
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})
