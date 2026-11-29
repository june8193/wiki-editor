// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CodeParser } from '../editor/codeBlockHighlight'
import * as diffSyntaxHighlight from '../utils/diffSyntaxHighlight'
import { useCodeLanguageParser } from './useCodeLanguageParser'

function createDeferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

describe('useCodeLanguageParser', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('returns null and skips resolution when disabled or filePath is empty', () => {
    const syncSpy = vi.spyOn(diffSyntaxHighlight, 'resolveDiffLanguageParserSync')
    const loadSpy = vi.spyOn(diffSyntaxHighlight, 'loadDiffLanguageParser')

    const { result: disabledResult } = renderHook(() =>
      useCodeLanguageParser('src/app.ts', false)
    )
    expect(disabledResult.current).toBeNull()

    const { result: emptyResult } = renderHook(() => useCodeLanguageParser('', true))
    expect(emptyResult.current).toBeNull()

    expect(syncSpy).not.toHaveBeenCalled()
    expect(loadSpy).not.toHaveBeenCalled()
  })

  it('resolves bundled parsers synchronously without calling loadDiffLanguageParser', () => {
    const loadSpy = vi.spyOn(diffSyntaxHighlight, 'loadDiffLanguageParser')

    const { result } = renderHook(() => useCodeLanguageParser('src/example.ts', true))

    expect(result.current).not.toBeNull()
    expect(loadSpy).not.toHaveBeenCalled()
  })

  it('loads uncached async parsers and ignores stale results when filePath changes', async () => {
    const parserA = { name: 'parser-a' } as unknown as CodeParser
    const parserB = { name: 'parser-b' } as unknown as CodeParser
    const deferredA = createDeferred<CodeParser | null>()
    const deferredB = createDeferred<CodeParser | null>()

    vi.spyOn(diffSyntaxHighlight, 'resolveDiffLanguageParserSync').mockImplementation(() => ({
      parser: null,
      needsAsyncLoad: true
    }))
    vi.spyOn(diffSyntaxHighlight, 'loadDiffLanguageParser').mockImplementation((path) =>
      path === 'first.rb' ? deferredA.promise : deferredB.promise
    )

    const { result, rerender } = renderHook(
      ({ filePath, enabled }) => useCodeLanguageParser(filePath, enabled),
      { initialProps: { filePath: 'first.rb', enabled: true } }
    )

    expect(result.current).toBeNull()

    // Switch path before first.rb finishes loading
    rerender({ filePath: 'second.py', enabled: true })
    expect(result.current).toBeNull()

    // Stale first.rb resolves after path switch -> must be ignored
    await act(async () => {
      deferredA.resolve(parserA)
      await deferredA.promise
    })
    expect(result.current).toBeNull()

    // Active second.py resolves -> applied
    await act(async () => {
      deferredB.resolve(parserB)
      await deferredB.promise
    })
    expect(result.current).toBe(parserB)
  })

  it('clears previously loaded async parser when disabled or switched to unsupported path', async () => {
    const parserA = { name: 'parser-a' } as unknown as CodeParser
    const deferredA = createDeferred<CodeParser | null>()

    vi.spyOn(diffSyntaxHighlight, 'resolveDiffLanguageParserSync').mockImplementation((path) =>
      path === 'first.rb'
        ? { parser: null, needsAsyncLoad: true }
        : { parser: null, needsAsyncLoad: false }
    )
    vi.spyOn(diffSyntaxHighlight, 'loadDiffLanguageParser').mockReturnValue(deferredA.promise)

    const { result, rerender } = renderHook(
      ({ filePath, enabled }) => useCodeLanguageParser(filePath, enabled),
      { initialProps: { filePath: 'first.rb', enabled: true } }
    )

    await act(async () => {
      deferredA.resolve(parserA)
      await deferredA.promise
    })
    expect(result.current).toBe(parserA)

    rerender({ filePath: 'README.unknown', enabled: true })
    expect(result.current).toBeNull()

    rerender({ filePath: 'first.rb', enabled: false })
    expect(result.current).toBeNull()
  })
})
