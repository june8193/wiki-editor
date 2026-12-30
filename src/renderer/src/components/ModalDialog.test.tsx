import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ModalDialog } from './ModalDialog'

describe('ModalDialog', () => {
  it('renders native <dialog> opened via showModal() without redundant role="dialog" or aria-modal', () => {
    const onClose = vi.fn()
    const { unmount } = render(
      <ModalDialog ariaLabel="테스트 모달" onClose={onClose}>
        <p>내용</p>
      </ModalDialog>
    )

    const dialog = screen.getByRole('dialog', { name: '테스트 모달' })
    expect(dialog.tagName).toBe('DIALOG')
    expect((dialog as HTMLDialogElement).open).toBe(true)
    expect(dialog).not.toHaveAttribute('role')
    expect(dialog).not.toHaveAttribute('aria-modal')
    expect(dialog).toHaveAttribute('closedby', 'any')

    // Esc invokes onClose while keeping controlled dialog open until parent unmounts
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect((dialog as HTMLDialogElement).open).toBe(true)

    // Unmounting closes dialog cleanly without calling onClose again
    unmount()
    expect((dialog as HTMLDialogElement).open).toBe(false)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('respects closedBy="closerequest" and blocks dismissal when isDismissDisabled is true', () => {
    const onClose = vi.fn()
    const { rerender } = render(
      <ModalDialog ariaLabel="확인창" closedBy="closerequest" onClose={onClose}>
        <p>확인</p>
      </ModalDialog>
    )

    const dialog = screen.getByRole('dialog', { name: '확인창' })
    expect(dialog).toHaveAttribute('closedby', 'closerequest')

    fireEvent.click(dialog, { clientX: -10, clientY: -10 })
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)

    rerender(
      <ModalDialog ariaLabel="확인창" closedBy="any" isDismissDisabled onClose={onClose}>
        <p>잠금</p>
      </ModalDialog>
    )
    expect(dialog).toHaveAttribute('closedby', 'none')

    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.click(dialog, { clientX: -10, clientY: -10 })
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('dismisses only the topmost stacked modal on Escape', () => {
    const onCloseLower = vi.fn()
    const onCloseUpper = vi.fn()
    render(
      <>
        <ModalDialog ariaLabel="하단 모달" onClose={onCloseLower}>
          <p>하단</p>
        </ModalDialog>
        <ModalDialog ariaLabel="상단 모달" onClose={onCloseUpper}>
          <p>상단</p>
        </ModalDialog>
      </>
    )

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onCloseUpper).toHaveBeenCalledTimes(1)
    expect(onCloseLower).not.toHaveBeenCalled()
  })
})
