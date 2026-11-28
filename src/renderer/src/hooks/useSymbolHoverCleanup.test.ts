// @vitest-environment jsdom
import { renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useLineSymbolHover } from './useSymbolHoverCleanup'

describe('useLineSymbolHover getLineInteractionProps', () => {
  it('returns empty props when lineNumber is null, only onMouseLeave when disabled, and all handlers when enabled', () => {
    const { result } = renderHook(() =>
      useLineSymbolHover({
        isSymbolNavEnabled: false,
        activeSyntaxParser: null,
        onSymbolNavigate: vi.fn(),
        onSymbolContextMenu: vi.fn(),
        onFindReferences: vi.fn()
      })
    )

    expect(result.current.getLineInteractionProps('const a = 1', null, 'new')).toEqual({})

    const disabledProps = result.current.getLineInteractionProps('note', 3, 'old', true)
    expect(disabledProps.onMouseMove).toBeUndefined()
    expect(disabledProps.onClick).toBeUndefined()
    expect(disabledProps.onContextMenu).toBeUndefined()
    expect(typeof disabledProps.onMouseLeave).toBe('function')

    const enabledProps = result.current.getLineInteractionProps('const a = 1', 4, 'new', false)
    expect(typeof enabledProps.onMouseMove).toBe('function')
    expect(typeof enabledProps.onMouseLeave).toBe('function')
    expect(typeof enabledProps.onClick).toBe('function')
    expect(typeof enabledProps.onContextMenu).toBe('function')
  })
})
