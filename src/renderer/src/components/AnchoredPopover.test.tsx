import { useRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { AnchoredPopover } from './AnchoredPopover'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('AnchoredPopover', () => {
  it('opens an element-anchored popover="auto" via showPopover({ source }) and hides on unmount', () => {
    const showPopoverSpy = vi.spyOn(HTMLElement.prototype, 'showPopover')
    const hidePopoverSpy = vi.spyOn(HTMLElement.prototype, 'hidePopover')
    const onDismiss = vi.fn()

    function Harness({ open }: { open: boolean }) {
      const anchorRef = useRef<HTMLButtonElement | null>(null)
      return (
        <div>
          <button ref={anchorRef} type="button">
            Trigger
          </button>
          {open && (
            <AnchoredPopover
              anchorRef={anchorRef}
              placement="block-end-end"
              role="menu"
              ariaLabel="Element menu"
              className="custom-menu"
              onDismiss={onDismiss}
            >
              <button type="button" role="menuitem">
                Action
              </button>
            </AnchoredPopover>
          )}
        </div>
      )
    }

    const { rerender } = render(<Harness open={true} />)
    const trigger = screen.getByRole('button', { name: 'Trigger' })
    const menu = screen.getByRole('menu', { name: 'Element menu' })

    expect(menu).toHaveAttribute('popover', 'auto')
    expect(menu).toHaveClass('anchored-popover', 'anchored-popover--block-end-end', 'custom-menu')
    expect(showPopoverSpy).toHaveBeenCalledWith({ source: trigger })
    expect(onDismiss).not.toHaveBeenCalled()

    rerender(<Harness open={false} />)
    expect(hidePopoverSpy).toHaveBeenCalledTimes(1)
    expect(onDismiss).not.toHaveBeenCalled()
  })

  it('positions a 0x0 fixed point anchor immediately before the popover for cursor-anchored menus', () => {
    const showPopoverSpy = vi.spyOn(HTMLElement.prototype, 'showPopover')
    render(
      <AnchoredPopover
        point={{ x: 145, y: 220 }}
        role="menu"
        ariaLabel="Cursor menu"
        onDismiss={vi.fn()}
      >
        <button type="button" role="menuitem">
          Copy
        </button>
      </AnchoredPopover>
    )

    const menu = screen.getByRole('menu', { name: 'Cursor menu' })
    const anchor = menu.previousElementSibling as HTMLElement | null
    expect(anchor).not.toBeNull()
    expect(anchor).toHaveClass('popover-point-anchor')
    expect(anchor!.style.left).toBe('145px')
    expect(anchor!.style.top).toBe('220px')
    expect(menu).toHaveAttribute('popover', 'auto')
    expect(menu).toHaveClass('anchored-popover', 'anchored-popover--point')
    expect(showPopoverSpy).toHaveBeenCalledWith({ source: anchor })
  })

  it('calls onDismiss with outside on outside pointerdown/mousedown and escape on Escape', () => {
    const onDismiss = vi.fn()
    function Harness() {
      const anchorRef = useRef<HTMLButtonElement | null>(null)
      return (
        <div>
          <button ref={anchorRef} type="button">
            Trigger
          </button>
          <button type="button">Outside</button>
          <AnchoredPopover
            anchorRef={anchorRef}
            role="menu"
            ariaLabel="Dismiss test menu"
            onDismiss={onDismiss}
          >
            <button type="button" role="menuitem">
              Inside
            </button>
          </AnchoredPopover>
        </div>
      )
    }

    render(<Harness />)
    // Inside clicks do not dismiss
    fireEvent.mouseDown(screen.getByRole('menuitem', { name: 'Inside' }))
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Trigger' }))
    expect(onDismiss).not.toHaveBeenCalled()

    // Outside click dismisses once
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Outside' }))
    expect(onDismiss).toHaveBeenCalledTimes(1)
    expect(onDismiss).toHaveBeenLastCalledWith('outside')
  })

  it('reports escape dismissal reason when Escape closes the popover', () => {
    const onDismiss = vi.fn()
    render(
      <AnchoredPopover
        point={{ x: 20, y: 30 }}
        role="menu"
        ariaLabel="Escape menu"
        onDismiss={onDismiss}
      >
        <button type="button" role="menuitem">
          Item
        </button>
      </AnchoredPopover>
    )

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onDismiss).toHaveBeenCalledTimes(1)
    expect(onDismiss).toHaveBeenCalledWith('escape')
  })

  it('supports popover="manual" without light-dismiss on outside clicks or Escape', () => {
    const onDismiss = vi.fn()
    render(
      <div>
        <button type="button">Outside</button>
        <AnchoredPopover
          point={{ x: 50, y: 60 }}
          popoverMode="manual"
          role="status"
          ariaLabel="Manual notice"
          onDismiss={onDismiss}
        >
          Notice
        </AnchoredPopover>
      </div>
    )

    const notice = screen.getByRole('status', { name: 'Manual notice' })
    expect(notice).toHaveAttribute('popover', 'manual')
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Outside' }))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onDismiss).not.toHaveBeenCalled()
  })
})
