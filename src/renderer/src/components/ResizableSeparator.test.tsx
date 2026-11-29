// @vitest-environment jsdom
import { useRef, useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ResizableSeparator } from './ResizableSeparator'

function mockRect(element: HTMLElement, rect: { left: number; top: number; width: number; height: number }): void {
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({
    left: rect.left,
    top: rect.top,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
    width: rect.width,
    height: rect.height,
    x: rect.left,
    y: rect.top,
    toJSON: () => ({})
  })
}

describe('ResizableSeparator', () => {
  it('supports vertical pixel mode with pointer drag, blur release, cursor lock, keyboard, and double-click reset', () => {
    function Harness({ direction = 1 as 1 | -1 }) {
      const [width, setWidth] = useState(260)
      return (
        <ResizableSeparator
          orientation="vertical"
          mode="pixel"
          value={width}
          bounds={{ min: 180, max: 500, defaultValue: 260 }}
          direction={direction}
          ariaLabel="사이드바 너비 조절"
          bodyClassName="is-resizing-sidebar"
          className="sidebar-resizer"
          onChange={setWidth}
        />
      )
    }

    const { rerender } = render(<Harness direction={1} />)
    const sep = screen.getByRole('separator', { name: '사이드바 너비 조절' })

    expect(sep).toHaveAttribute('aria-orientation', 'vertical')
    expect(sep).toHaveAttribute('aria-valuemin', '180')
    expect(sep).toHaveAttribute('aria-valuemax', '500')
    expect(sep).toHaveAttribute('aria-valuenow', '260')
    expect(sep).toHaveAttribute('tabindex', '0')
    expect(sep).toHaveClass('sidebar-resizer')

    // Keyboard steps
    fireEvent.keyDown(sep, { key: 'ArrowRight' })
    expect(sep).toHaveAttribute('aria-valuenow', '280')
    fireEvent.keyDown(sep, { key: 'ArrowLeft' })
    expect(sep).toHaveAttribute('aria-valuenow', '260')

    // Non-primary button ignored
    fireEvent.pointerDown(sep, { button: 2, clientX: 260 })
    expect(document.body).not.toHaveClass('is-resizing-sidebar')

    // Pointer drag + cursor lock + blur release
    fireEvent.pointerDown(sep, { button: 0, clientX: 260 })
    expect(sep).toHaveClass('is-dragging')
    expect(document.body).toHaveClass('is-resizing-sidebar')
    expect(document.body.style.cursor).toBe('col-resize')
    expect(document.body.style.userSelect).toBe('none')

    fireEvent.pointerMove(window, { clientX: 340 })
    expect(sep).toHaveAttribute('aria-valuenow', '340')

    fireEvent.pointerMove(window, { clientX: 900 })
    expect(sep).toHaveAttribute('aria-valuenow', '500')

    fireEvent(window, new Event('blur'))
    expect(sep).not.toHaveClass('is-dragging')
    expect(document.body).not.toHaveClass('is-resizing-sidebar')
    expect(document.body.style.cursor).toBe('')
    expect(document.body.style.userSelect).toBe('')

    // Double-click restores defaultValue
    fireEvent.doubleClick(sep)
    expect(sep).toHaveAttribute('aria-valuenow', '260')

    // Inverted direction (-1, e.g. right sidebar)
    rerender(<Harness direction={-1} />)
    fireEvent.keyDown(sep, { key: 'ArrowLeft' })
    expect(sep).toHaveAttribute('aria-valuenow', '280')
    fireEvent.mouseDown(sep, { button: 0, clientX: 500 })
    fireEvent.mouseMove(window, { clientX: 460 }) // deltaX = -40 * -1 = +40 => 320
    expect(sep).toHaveAttribute('aria-valuenow', '320')
    fireEvent.mouseUp(window)
  })

  it('supports horizontal pixel mode with inverted axis (e.g. bottom terminal)', () => {
    function Harness() {
      const [height, setHeight] = useState(240)
      return (
        <ResizableSeparator
          orientation="horizontal"
          mode="pixel"
          value={height}
          bounds={{ min: 120, max: 480, defaultValue: 240 }}
          direction={-1}
          precision={0}
          ariaLabel="터미널 패널 높이 조절"
          bodyClassName="is-resizing-terminal"
          onChange={setHeight}
        />
      )
    }

    render(<Harness />)
    const sep = screen.getByRole('separator', { name: '터미널 패널 높이 조절' })

    expect(sep).toHaveAttribute('aria-orientation', 'horizontal')
    fireEvent.keyDown(sep, { key: 'ArrowUp' })
    expect(sep).toHaveAttribute('aria-valuenow', '260')
    fireEvent.keyDown(sep, { key: 'ArrowDown' })
    expect(sep).toHaveAttribute('aria-valuenow', '240')

    fireEvent.pointerDown(sep, { button: 0, clientY: 500 })
    expect(document.body.style.cursor).toBe('row-resize')
    fireEvent.pointerMove(window, { clientY: 439.6 }) // +60.4 -> 300.4 -> rounded 300
    expect(sep).toHaveAttribute('aria-valuenow', '300')
    fireEvent.pointerUp(window)
  })

  it('supports horizontal ratio mode relative to containerRef with ARIA percentage and double-click reset', () => {
    function Harness() {
      const containerRef = useRef<HTMLDivElement | null>(null)
      const [ratio, setRatio] = useState(0.35)
      return (
        <div ref={containerRef} data-testid="container">
          <ResizableSeparator
            orientation="horizontal"
            mode="ratio"
            value={ratio}
            bounds={{ min: 0.2, max: 0.8, defaultValue: 0.5 }}
            containerRef={containerRef}
            precision={3}
            ariaLabel="섹션 높이 조절"
            bodyClassName="is-resizing-sections"
            onChange={setRatio}
          />
        </div>
      )
    }

    render(<Harness />)
    const container = screen.getByTestId('container')
    const sep = screen.getByRole('separator', { name: '섹션 높이 조절' })

    expect(sep).toHaveAttribute('aria-orientation', 'horizontal')
    expect(sep).toHaveAttribute('aria-valuemin', '20')
    expect(sep).toHaveAttribute('aria-valuemax', '80')
    expect(sep).toHaveAttribute('aria-valuenow', '35')

    fireEvent.keyDown(sep, { key: 'ArrowDown' })
    expect(sep).toHaveAttribute('aria-valuenow', '40')
    fireEvent.keyDown(sep, { key: 'ArrowUp' })
    expect(sep).toHaveAttribute('aria-valuenow', '35')

    // Zero-height container is safely ignored during drag
    mockRect(container, { left: 0, top: 100, width: 240, height: 0 })
    fireEvent.pointerDown(sep, { button: 0, clientY: 200 })
    fireEvent.pointerMove(window, { clientY: 300 })
    expect(sep).toHaveAttribute('aria-valuenow', '35')
    fireEvent.pointerUp(window)

    // Non-zero container
    mockRect(container, { left: 0, top: 100, width: 240, height: 500 })
    fireEvent.pointerDown(sep, { button: 0, clientY: 275 })
    fireEvent.pointerMove(window, { clientY: 225 }) // (225 - 100) / 500 = 0.25 -> 25%
    expect(sep).toHaveAttribute('aria-valuenow', '25')
    fireEvent.pointerMove(window, { clientY: 50 }) // clamped to 20%
    expect(sep).toHaveAttribute('aria-valuenow', '20')
    fireEvent.pointerUp(window)

    fireEvent.doubleClick(sep)
    expect(sep).toHaveAttribute('aria-valuenow', '50')
  })

  it('supports vertical ratio mode with optional allowReset=false and custom style', () => {
    function Harness() {
      const containerRef = useRef<HTMLDivElement | null>(null)
      const [ratio, setRatio] = useState(0.6)
      return (
        <div ref={containerRef} data-testid="split-container">
          <ResizableSeparator
            orientation="vertical"
            mode="ratio"
            value={ratio}
            bounds={{ min: 0.15, max: 0.85, defaultValue: 0.5 }}
            containerRef={containerRef}
            precision={4}
            allowReset={false}
            style={{ left: '60%' }}
            ariaLabel="분할 비율 조절"
            bodyClassName="is-resizing-split"
            onChange={setRatio}
          />
        </div>
      )
    }

    render(<Harness />)
    const container = screen.getByTestId('split-container')
    const sep = screen.getByRole('separator', { name: '분할 비율 조절' })

    expect(sep).toHaveAttribute('aria-orientation', 'vertical')
    expect(sep).toHaveAttribute('aria-valuemin', '15')
    expect(sep).toHaveAttribute('aria-valuemax', '85')
    expect(sep).toHaveAttribute('aria-valuenow', '60')
    expect(sep).toHaveStyle({ left: '60%' })

    fireEvent.keyDown(sep, { key: 'ArrowLeft' })
    expect(sep).toHaveAttribute('aria-valuenow', '55')
    fireEvent.keyDown(sep, { key: 'ArrowRight' })
    expect(sep).toHaveAttribute('aria-valuenow', '60')

    // allowReset=false ignores double-click
    fireEvent.doubleClick(sep)
    expect(sep).toHaveAttribute('aria-valuenow', '60')

    mockRect(container, { left: 100, top: 0, width: 1000, height: 400 })
    fireEvent.mouseDown(sep, { button: 0, clientX: 700 })
    fireEvent.mouseMove(window, { clientX: 400 }) // (400 - 100) / 1000 = 0.30 -> 30%
    expect(sep).toHaveAttribute('aria-valuenow', '30')
    fireEvent.mouseUp(window)
  })
})
