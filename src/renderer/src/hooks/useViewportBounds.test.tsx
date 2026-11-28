// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import {
  clampToBounds,
  computeDynamicBounds,
  stepBoundedValue,
  toAriaPercent,
  useDynamicViewportBounds,
  useViewportSize
} from './useViewportBounds'

function setWindowSize(width: number, height: number): void {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width })
  Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: height })
}

describe('useViewportBounds', () => {
  const originalWidth = window.innerWidth
  const originalHeight = window.innerHeight

  afterEach(() => {
    setWindowSize(originalWidth, originalHeight)
  })

  it('tracks positive window dimensions across resize events and ignores non-positive transient values', () => {
    setWindowSize(1280, 820)

    function Harness() {
      const size = useViewportSize({ width: 1024, height: 768 })
      return <div data-testid="viewport">{`${size.width}x${size.height}`}</div>
    }

    render(<Harness />)
    expect(screen.getByTestId('viewport')).toHaveTextContent('1280x820')

    act(() => {
      setWindowSize(900, 640)
      window.dispatchEvent(new Event('resize'))
    })
    expect(screen.getByTestId('viewport')).toHaveTextContent('900x640')

    // Minimized / transient non-positive values must be ignored
    act(() => {
      setWindowSize(0, -100)
      window.dispatchEvent(new Event('resize'))
    })
    expect(screen.getByTestId('viewport')).toHaveTextContent('900x640')

    act(() => {
      setWindowSize(Number.NaN, Number.POSITIVE_INFINITY)
      window.dispatchEvent(new Event('resize'))
    })
    expect(screen.getByTestId('viewport')).toHaveTextContent('900x640')
  })

  it('uses fallback dimensions when initial window size is non-positive', () => {
    setWindowSize(0, 0)

    function Harness() {
      const size = useViewportSize({ width: 1024, height: 768 })
      return <div data-testid="viewport">{`${size.width}x${size.height}`}</div>
    }

    render(<Harness />)
    expect(screen.getByTestId('viewport')).toHaveTextContent('1024x768')
  })

  it('computes dynamic bounds from viewport size, min, maxCap, ratio, and floorMax', () => {
    expect(
      computeDynamicBounds(1024, {
        min: 180,
        maxCap: 600,
        viewportRatio: 0.5,
        defaultValue: 260
      })
    ).toEqual({ min: 180, max: 512, defaultValue: 260 })

    expect(
      computeDynamicBounds(300, {
        min: 180,
        maxCap: 600,
        viewportRatio: 0.5,
        defaultValue: 260
      })
    ).toEqual({ min: 180, max: 180, defaultValue: 260 })

    expect(
      computeDynamicBounds(801, {
        min: 120,
        maxCap: 640,
        viewportRatio: 0.7,
        defaultValue: 240,
        floorMax: true
      })
    ).toEqual({ min: 120, max: 560, defaultValue: 240 })

    expect(
      computeDynamicBounds(Number.NaN, {
        min: 180,
        maxCap: 600,
        viewportRatio: 0.5,
        defaultValue: 260
      })
    ).toEqual({ min: 180, max: 600, defaultValue: 260 })
  })

  it('clamps and steps pixel and ratio values with non-finite fallback and precision rounding', () => {
    const pixelBounds = { min: 180, max: 512, defaultValue: 260 }
    expect(clampToBounds(100, pixelBounds)).toBe(180)
    expect(clampToBounds(600, pixelBounds)).toBe(512)
    expect(clampToBounds(Number.NaN, pixelBounds)).toBe(260)
    expect(clampToBounds(Number.POSITIVE_INFINITY, { min: 180, max: 200, defaultValue: 260 })).toBe(
      200
    )
    expect(clampToBounds(240.6, { min: 120, max: 480, defaultValue: 240 }, 0)).toBe(241)

    const ratioBounds = { min: 0.2, max: 0.8, defaultValue: 0.5 }
    expect(clampToBounds(0.1, ratioBounds, 3)).toBe(0.2)
    expect(clampToBounds(0.9, ratioBounds, 3)).toBe(0.8)
    expect(clampToBounds(Number.NaN, ratioBounds, 3)).toBe(0.5)
    expect(stepBoundedValue(0.35, 0.05, ratioBounds, 3)).toBe(0.4)
    expect(stepBoundedValue(0.2, -0.05, ratioBounds, 3)).toBe(0.2)
    expect(toAriaPercent(0.354, ratioBounds)).toBe(35)
    expect(toAriaPercent(0.95, ratioBounds)).toBe(80)
  })

  it('provides live dynamic viewport bounds via useDynamicViewportBounds', () => {
    setWindowSize(1024, 800)

    function Harness() {
      const bounds = useDynamicViewportBounds('width', {
        min: 180,
        maxCap: 600,
        viewportRatio: 0.5,
        defaultValue: 260
      })
      return <div data-testid="bounds">{`${bounds.min}:${bounds.max}:${bounds.defaultValue}`}</div>
    }

    render(<Harness />)
    expect(screen.getByTestId('bounds')).toHaveTextContent('180:512:260')

    act(() => {
      setWindowSize(1400, 800)
      window.dispatchEvent(new Event('resize'))
    })
    expect(screen.getByTestId('bounds')).toHaveTextContent('180:600:260')
  })
})
