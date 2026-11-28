import {
  useRef,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject
} from 'react'
import { usePointerDragSession } from '../hooks/usePointerDragSession'
import {
  clampToBounds,
  stepBoundedValue,
  toAriaPercent,
  type RangeBounds
} from '../hooks/useViewportBounds'

export type SeparatorOrientation = 'vertical' | 'horizontal'
export type SeparatorMode = 'pixel' | 'ratio'

export const DEFAULT_PIXEL_KEYBOARD_STEP = 20
export const DEFAULT_RATIO_KEYBOARD_STEP = 0.05

export interface ResizableSeparatorProps {
  /** 'vertical' = left/right resize bar (col-resize); 'horizontal' = top/bottom resize bar (row-resize) */
  orientation: SeparatorOrientation
  /** 'pixel' = delta from pointer start + px step; 'ratio' = container-relative 0..1 position + ratio step */
  mode: SeparatorMode
  /** Current value (px in pixel mode, 0..1 in ratio mode) */
  value: number
  /** Clamping bounds and double-click reset default */
  bounds: RangeBounds
  /** Accessible label for role="separator" */
  ariaLabel: string
  /** Body class applied during pointer drag */
  bodyClassName: string
  /** CSS class name(s) for the separator element */
  className?: string
  /** Optional inline style (e.g. split divider positioning) */
  style?: CSSProperties
  /** Required in 'ratio' mode to compute pointer position relative to container */
  containerRef?: RefObject<HTMLElement | null>
  /** Axis sign multiplier in 'pixel' mode (1 = standard, -1 = inverted like right sidebar / bottom terminal) */
  direction?: 1 | -1
  /** Keyboard step size (defaults to 20 in pixel mode, 0.05 in ratio mode) */
  keyboardStep?: number
  /** Decimal precision for clamping/rounding (e.g. 0 for integer px, 3 or 4 for ratio) */
  precision?: number
  /** Whether double-click resets to bounds.defaultValue (default: true) */
  allowReset?: boolean
  /** Callback invoked with the clamped next value */
  onChange: (nextValue: number) => void
}

function readPointerAxisCoordinate(
  event: { clientX: number; clientY: number },
  orientation: SeparatorOrientation
): number | null {
  const coord = orientation === 'vertical' ? event.clientX : event.clientY
  return typeof coord === 'number' && Number.isFinite(coord) ? coord : null
}

function readKeyboardSign(key: string, orientation: SeparatorOrientation): -1 | 0 | 1 {
  if (orientation === 'vertical') {
    return key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0
  }
  return key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0
}

/**
 * Accessible drag- and keyboard-resizable separator supporting both pixel-offset and
 * container-relative ratio modes with body cursor locking and blur cleanup.
 */
export function ResizableSeparator({
  orientation,
  mode,
  value,
  bounds,
  ariaLabel,
  bodyClassName,
  className,
  style,
  containerRef,
  direction = 1,
  keyboardStep,
  precision,
  allowReset = true,
  onChange
}: ResizableSeparatorProps) {
  const dragOriginRef = useRef<{ startPos: number; startValue: number } | null>(null)
  const latestRef = useRef({
    orientation,
    mode,
    bounds,
    containerRef,
    direction,
    precision,
    onChange
  })
  latestRef.current = {
    orientation,
    mode,
    bounds,
    containerRef,
    direction,
    precision,
    onChange
  }

  const { isDragging, handleDragStart } = usePointerDragSession({
    bodyClassName,
    cursor: orientation === 'vertical' ? 'col-resize' : 'row-resize',
    onDragStart: (event) => {
      const startPos = readPointerAxisCoordinate(event, latestRef.current.orientation)
      if (startPos === null) return
      dragOriginRef.current = { startPos, startValue: value }
    },
    onDragMove: (event) => {
      const current = latestRef.current
      const pos = readPointerAxisCoordinate(event, current.orientation)
      if (pos === null) return

      if (current.mode === 'pixel') {
        const origin = dragOriginRef.current
        if (!origin) return
        const delta = (pos - origin.startPos) * current.direction
        current.onChange(
          clampToBounds(origin.startValue + delta, current.bounds, current.precision)
        )
        return
      }

      const container = current.containerRef?.current
      if (!container) return
      const rect = container.getBoundingClientRect()
      const span = current.orientation === 'vertical' ? rect.width : rect.height
      if (span <= 0) return
      const originEdge = current.orientation === 'vertical' ? rect.left : rect.top
      const rawRatio = (pos - originEdge) / span
      current.onChange(clampToBounds(rawRatio, current.bounds, current.precision))
    },
    onDragEnd: () => {
      dragOriginRef.current = null
    }
  })

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    const keySign = readKeyboardSign(event.key, orientation)
    if (keySign === 0) return
    event.preventDefault()
    event.stopPropagation()

    const step =
      keyboardStep ?? (mode === 'pixel' ? DEFAULT_PIXEL_KEYBOARD_STEP : DEFAULT_RATIO_KEYBOARD_STEP)
    const effectiveDelta = step * keySign * (mode === 'pixel' ? direction : 1)
    onChange(stepBoundedValue(value, effectiveDelta, bounds, precision))
  }

  const handleDoubleClick = (): void => {
    onChange(clampToBounds(bounds.defaultValue, bounds, precision))
  }

  const isRatio = mode === 'ratio'
  const ariaMin = isRatio ? Math.round(bounds.min * 100) : bounds.min
  const ariaMax = isRatio ? Math.round(bounds.max * 100) : bounds.max
  const ariaNow = isRatio
    ? toAriaPercent(value, bounds)
    : clampToBounds(value, bounds, precision)

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-orientation={orientation}
      aria-valuemin={ariaMin}
      aria-valuemax={ariaMax}
      aria-valuenow={ariaNow}
      className={`${className ?? 'resizable-separator'}${isDragging ? ' is-dragging' : ''}`}
      style={style}
      onPointerDown={handleDragStart}
      onMouseDown={handleDragStart}
      onKeyDown={handleKeyDown}
      onDoubleClick={allowReset ? handleDoubleClick : undefined}
    />
  )
}
