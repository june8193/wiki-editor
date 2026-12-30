import {
  type KeyboardEventHandler,
  type MouseEventHandler,
  type ReactNode,
  type RefObject,
  useLayoutEffect,
  useRef
} from 'react'

export type PopoverAnchorPlacement =
  | 'block-end-start'
  | 'block-end-end'
  | 'point'
  | 'block-end-match-width'

export type PopoverDismissReason = 'outside' | 'escape'

export interface PopoverPoint {
  x: number
  y: number
}

export interface AnchoredPopoverProps {
  anchorRef?: RefObject<HTMLElement | null>
  point?: PopoverPoint | null
  placement?: PopoverAnchorPlacement
  popoverMode?: 'auto' | 'manual'
  className?: string
  role?: 'menu' | 'dialog' | 'listbox' | 'status'
  ariaLabel?: string
  testId?: string
  instantSwitch?: boolean
  onDismiss?: (reason: PopoverDismissReason) => void
  onMouseDown?: MouseEventHandler<HTMLDivElement>
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>
  children: ReactNode
}

/**
 * Shared native Popover API + CSS Anchor Positioning overlay container.
 * Uses an implicit anchor established via `showPopover({ source })` either from `anchorRef`
 * or from a zero-size fixed point anchor rendered directly before the popover.
 */
export function AnchoredPopover({
  anchorRef,
  point = null,
  placement,
  popoverMode = 'auto',
  className,
  role,
  ariaLabel,
  testId,
  instantSwitch = false,
  onDismiss,
  onMouseDown,
  onKeyDown,
  children
}: AnchoredPopoverProps) {
  const popoverElRef = useRef<HTMLDivElement | null>(null)
  const pointAnchorRef = useRef<HTMLSpanElement | null>(null)
  const onDismissRef = useRef(onDismiss)
  const isUnmountingRef = useRef(false)
  const escapePendingRef = useRef(false)
  const hasPoint = point !== null
  onDismissRef.current = onDismiss

  const resolvedPlacement: PopoverAnchorPlacement =
    placement ?? (hasPoint ? 'point' : 'block-end-start')

  useLayoutEffect(() => {
    const popoverEl = popoverElRef.current
    if (!popoverEl) return
    isUnmountingRef.current = false
    escapePendingRef.current = false

    const source = hasPoint ? pointAnchorRef.current : anchorRef?.current ?? undefined
    popoverEl.showPopover(source ? { source } : undefined)

    const handleToggle = (event: Event): void => {
      const toggleEvent = event as Event & { newState?: string }
      if (toggleEvent.newState !== 'closed' || isUnmountingRef.current) return
      const reason: PopoverDismissReason = escapePendingRef.current ? 'escape' : 'outside'
      escapePendingRef.current = false
      onDismissRef.current?.(reason)
    }

    const handleKeyDownBubble = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.isComposing && !event.defaultPrevented) {
        escapePendingRef.current = true
      }
    }

    const clearEscapeFlag = (): void => {
      escapePendingRef.current = false
    }

    popoverEl.addEventListener('toggle', handleToggle)
    if (popoverMode === 'auto') {
      document.addEventListener('keydown', handleKeyDownBubble)
      document.addEventListener('pointerdown', clearEscapeFlag, true)
      document.addEventListener('mousedown', clearEscapeFlag, true)
      window.addEventListener('blur', clearEscapeFlag)
    }

    return () => {
      isUnmountingRef.current = true
      popoverEl.removeEventListener('toggle', handleToggle)
      if (popoverMode === 'auto') {
        document.removeEventListener('keydown', handleKeyDownBubble)
        document.removeEventListener('pointerdown', clearEscapeFlag, true)
        document.removeEventListener('mousedown', clearEscapeFlag, true)
        window.removeEventListener('blur', clearEscapeFlag)
      }
      popoverEl.hidePopover()
    }
  }, [anchorRef, hasPoint, popoverMode])

  const classes = [
    'anchored-popover',
    `anchored-popover--${resolvedPlacement}`,
    className
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <>
      {point && (
        <span
          ref={pointAnchorRef}
          className="popover-point-anchor"
          aria-hidden="true"
          style={{ left: `${point.x}px`, top: `${point.y}px` }}
        />
      )}
      <div
        ref={popoverElRef}
        popover={popoverMode}
        role={role}
        aria-label={ariaLabel}
        data-testid={testId}
        data-instant-switch={instantSwitch ? '' : undefined}
        className={classes}
        onMouseDown={onMouseDown}
        onKeyDown={onKeyDown}
      >
        {children}
      </div>
    </>
  )
}
