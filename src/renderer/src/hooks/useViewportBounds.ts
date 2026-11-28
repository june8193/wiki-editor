import { useMemo, useRef, useSyncExternalStore } from 'react'

export const DEFAULT_VIEWPORT_WIDTH = 1024
export const DEFAULT_VIEWPORT_HEIGHT = 768

export interface ViewportSize {
  width: number
  height: number
}

export interface RangeBounds {
  min: number
  max: number
  defaultValue: number
}

export interface DynamicBoundsSpec {
  min: number
  maxCap: number
  viewportRatio: number
  defaultValue: number
  floorMax?: boolean
}

function subscribeWindowResize(callback: () => void): () => void {
  window.addEventListener('resize', callback)
  return () => window.removeEventListener('resize', callback)
}

function readPositiveDimension(readValue: () => number, fallback: number): number {
  if (typeof window !== 'undefined') {
    const value = readValue()
    if (Number.isFinite(value) && value > 0) {
      return value
    }
  }
  return fallback
}

function roundToPrecision(value: number, precision?: number): number {
  if (precision === undefined) {
    return value
  }
  if (precision <= 0) {
    return Math.round(value)
  }
  const factor = 10 ** precision
  return Math.round(value * factor) / factor
}

/**
 * Clamps `value` into `[bounds.min, Math.max(bounds.min, bounds.max)]`,
 * falling back to `bounds.defaultValue` (or `bounds.min`) on non-finite input.
 */
export function clampToBounds(value: number, bounds: RangeBounds, precision?: number): number {
  const effectiveMax = Math.max(bounds.min, bounds.max)
  const target = Number.isFinite(value)
    ? value
    : Number.isFinite(bounds.defaultValue)
      ? bounds.defaultValue
      : bounds.min
  const clamped = Math.min(effectiveMax, Math.max(bounds.min, target))
  return roundToPrecision(clamped, precision)
}

/**
 * Applies a relative `delta` to `value`, rounding away IEEE-754 float drift before clamping.
 */
export function stepBoundedValue(
  value: number,
  delta: number,
  bounds: RangeBounds,
  precision?: number
): number {
  const base = clampToBounds(value, bounds, precision)
  const stepped = roundToPrecision(base + delta, precision)
  return clampToBounds(stepped, bounds, precision)
}

/**
 * Computes dynamic `[min, max]` bounds from `viewportSize * spec.viewportRatio`,
 * clamped to `[spec.min, spec.maxCap]` (with optional `Math.floor` on `max`).
 */
export function computeDynamicBounds(
  viewportSize: number,
  spec: DynamicBoundsSpec
): RangeBounds {
  const rawMax = !Number.isFinite(viewportSize)
    ? spec.maxCap
    : Math.max(spec.min, Math.min(spec.maxCap, viewportSize * spec.viewportRatio))
  const max = spec.floorMax ? Math.floor(rawMax) : rawMax
  return {
    min: spec.min,
    max,
    defaultValue: spec.defaultValue
  }
}

/**
 * Converts a ratio into an integer percentage `[0..100]` clamped within `bounds`.
 */
export function toAriaPercent(ratio: number, bounds: RangeBounds): number {
  return Math.round(clampToBounds(ratio, bounds) * 100)
}

/**
 * Tracks positive `window.innerWidth` and `window.innerHeight` across resize events,
 * ignoring transient non-positive values (e.g. minimized windows).
 */
export function useViewportSize(fallback?: Partial<ViewportSize>): ViewportSize {
  const fallbackWidth = fallback?.width ?? DEFAULT_VIEWPORT_WIDTH
  const fallbackHeight = fallback?.height ?? DEFAULT_VIEWPORT_HEIGHT
  const snapshotRef = useRef<ViewportSize>({
    width: readPositiveDimension(() => window.innerWidth, fallbackWidth),
    height: readPositiveDimension(() => window.innerHeight, fallbackHeight)
  })

  return useSyncExternalStore(subscribeWindowResize, () => {
    const prev = snapshotRef.current
    const nextWidth = readPositiveDimension(() => window.innerWidth, prev.width)
    const nextHeight = readPositiveDimension(() => window.innerHeight, prev.height)
    if (nextWidth !== prev.width || nextHeight !== prev.height) {
      snapshotRef.current = { width: nextWidth, height: nextHeight }
    }
    return snapshotRef.current
  })
}

/**
 * Tracks a window axis (`'width'` or `'height'`) and derives dynamic `RangeBounds` from it.
 */
export function useDynamicViewportBounds(
  axis: 'width' | 'height',
  spec: DynamicBoundsSpec,
  fallbackViewportSize?: number
): RangeBounds {
  const size = useViewportSize(
    axis === 'width' ? { width: fallbackViewportSize } : { height: fallbackViewportSize }
  )
  const axisSize = axis === 'width' ? size.width : size.height
  return useMemo(
    () => computeDynamicBounds(axisSize, spec),
    [axisSize, spec.min, spec.maxCap, spec.viewportRatio, spec.defaultValue, spec.floorMax]
  )
}
