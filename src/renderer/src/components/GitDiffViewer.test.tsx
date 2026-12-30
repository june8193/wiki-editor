import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { GitDiffRequest, GitFileDiff } from '@shared/git'
import { typescriptLanguage } from '@codemirror/lang-javascript'
import * as diffSyntaxHighlight from '../utils/diffSyntaxHighlight'
import {
  installResizeObserverStub,
  installScrollContainerStub,
  mockElementBoundingRect
} from '../test/domLayoutStub'
import { GitDiffViewer } from './GitDiffViewer'

function matchDiffLineText(expected: string) {
  return (_: string, el: Element | null) =>
    Boolean(el?.classList.contains('git-diff-line-text') && el.textContent === expected)
}

function makeDiff(overrides: Partial<GitFileDiff> = {}): GitFileDiff {
  return {
    path: 'docs/guide.md',
    status: 'M',
    isBinary: false,
    isTruncated: false,
    existsInWorkspace: true,
    rawPatch: [
      'diff --git a/docs/guide.md b/docs/guide.md',
      '--- a/docs/guide.md',
      '+++ b/docs/guide.md',
      '@@ -1,3 +1,3 @@',
      ' line 1',
      '-old line',
      '+new line',
      ' line 3'
    ].join('\n'),
    ...overrides
  }
}

function makeLargePatch(lineCount: number, filePath = 'src/large.ts', prefix = 'line'): string {
  const lines = [
    `diff --git a/${filePath} b/${filePath}`,
    `--- a/${filePath}`,
    `+++ b/${filePath}`,
    `@@ -1,${lineCount} +1,${lineCount} @@`
  ]
  for (let i = 1; i <= lineCount; i += 1) {
    lines.push(`+const ${prefix}_${i} = ${i}`)
  }
  return lines.join('\n')
}

describe('GitDiffViewer', () => {
  it('renders header metadata, defaults to side-by-side, switches to inline, and triggers 파일 열기', async () => {
    const user = userEvent.setup()
    const onChangeViewMode = vi.fn()
    const onOpenFile = vi.fn()
    const request: GitDiffRequest = { kind: 'staged', path: 'docs/guide.md', status: 'M' }

    const { rerender } = render(
      <GitDiffViewer
        request={request}
        viewMode="side-by-side"
        state={{ status: 'loaded', diff: makeDiff() }}
        onChangeViewMode={onChangeViewMode}
        onOpenFile={onOpenFile}
      />
    )

    expect(screen.getByText('docs/guide.md')).toBeTruthy()
    expect(screen.getByText('Staged')).toBeTruthy()
    expect(screen.getByRole('button', { name: '원문 좌우' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: '원문 인라인' }).getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByRole('button', { name: '렌더링 비교' }).getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByTestId('diff-side-by-side')).toBeTruthy()
    expect(screen.getByText(matchDiffLineText('old line'))).toBeTruthy()
    expect(screen.getByText(matchDiffLineText('new line'))).toBeTruthy()

    await user.click(screen.getByRole('button', { name: '원문 인라인' }))
    expect(onChangeViewMode).toHaveBeenCalledWith('inline')

    const openBtn = screen.getByRole('button', { name: '파일 열기' })
    expect((openBtn as HTMLButtonElement).disabled).toBe(false)
    await user.click(openBtn)
    expect(onOpenFile).toHaveBeenCalledWith('docs/guide.md')

    rerender(
      <GitDiffViewer
        request={{ kind: 'unstaged', path: 'docs/guide.md', status: 'M' }}
        viewMode="inline"
        state={{ status: 'loaded', diff: makeDiff() }}
        onChangeViewMode={onChangeViewMode}
        onOpenFile={onOpenFile}
      />
    )
    expect(screen.getByText('Working Tree')).toBeTruthy()
    expect(screen.getByTestId('diff-inline')).toBeTruthy()
  })

  it('handles loading, error, binary, empty, truncation warning, and missing-in-workspace states', () => {
    const request: GitDiffRequest = { kind: 'unstaged', path: 'assets/logo.png', status: '?' }
    const { rerender } = render(
      <GitDiffViewer
        request={request}
        viewMode="side-by-side"
        state={{ status: 'loading' }}
        onChangeViewMode={vi.fn()}
        onOpenFile={vi.fn()}
      />
    )
    expect(screen.getByText(/Diff 불러오는 중/)).toBeTruthy()

    rerender(
      <GitDiffViewer
        request={request}
        viewMode="side-by-side"
        state={{ status: 'error', errorMessage: 'Diff 로드 실패' }}
        onChangeViewMode={vi.fn()}
        onOpenFile={vi.fn()}
      />
    )
    expect(screen.getByText('Diff 로드 실패')).toBeTruthy()

    rerender(
      <GitDiffViewer
        request={request}
        viewMode="side-by-side"
        state={{
          status: 'loaded',
          diff: makeDiff({ path: 'assets/logo.png', isBinary: true, rawPatch: '' })
        }}
        onChangeViewMode={vi.fn()}
        onOpenFile={vi.fn()}
      />
    )
    expect(screen.getByText('바이너리 파일은 Diff 미리보기를 지원하지 않습니다.')).toBeTruthy()

    rerender(
      <GitDiffViewer
        request={request}
        viewMode="side-by-side"
        state={{
          status: 'loaded',
          diff: makeDiff({ existsInWorkspace: false, rawPatch: '' })
        }}
        onChangeViewMode={vi.fn()}
        onOpenFile={vi.fn()}
      />
    )
    expect(screen.getByText('표시할 텍스트 변경 사항이 없습니다.')).toBeTruthy()
    expect((screen.getByRole('button', { name: '파일 열기' }) as HTMLButtonElement).disabled).toBe(
      true
    )

    rerender(
      <GitDiffViewer
        request={request}
        viewMode="side-by-side"
        state={{ status: 'loaded', diff: makeDiff({ isTruncated: true }) }}
        onChangeViewMode={vi.fn()}
        onOpenFile={vi.fn()}
      />
    )
    expect(screen.getByRole('status').textContent).toMatch(/1MB/)
  })

  it('highlights changed intra-line tokens in both side-by-side and inline modes, and falls back to full-line highlight for long lines', () => {
    const patch = [
      'diff --git a/docs/guide.md b/docs/guide.md',
      '--- a/docs/guide.md',
      '+++ b/docs/guide.md',
      '@@ -1,3 +1,3 @@',
      ' unchanged header',
      '-const value = "alpha"',
      '+const value = "beta"',
      ' unchanged footer'
    ].join('\n')

    const { container, rerender } = render(
      <GitDiffViewer
        request={{ kind: 'unstaged', path: 'docs/guide.md', status: 'M' }}
        viewMode="side-by-side"
        state={{ status: 'loaded', diff: makeDiff({ rawPatch: patch }) }}
        onChangeViewMode={vi.fn()}
        onOpenFile={vi.fn()}
      />
    )

    const sideMarks = Array.from(container.querySelectorAll('mark.git-diff-word-highlight'))
    expect(sideMarks.map((el) => el.textContent)).toEqual(['alpha', 'beta'])

    rerender(
      <GitDiffViewer
        request={{ kind: 'unstaged', path: 'docs/guide.md', status: 'M' }}
        viewMode="inline"
        state={{ status: 'loaded', diff: makeDiff({ rawPatch: patch }) }}
        onChangeViewMode={vi.fn()}
        onOpenFile={vi.fn()}
      />
    )

    const inlineMarks = Array.from(container.querySelectorAll('mark.git-diff-word-highlight'))
    expect(inlineMarks.map((el) => el.textContent)).toEqual(['alpha', 'beta'])

    // Long line fallback: highlights full line when line exceeds performance guard
    const longOld = `prefix ${'a'.repeat(600)} old`
    const longNew = `prefix ${'a'.repeat(600)} new`
    const longPatch = [
      'diff --git a/docs/guide.md b/docs/guide.md',
      '--- a/docs/guide.md',
      '+++ b/docs/guide.md',
      '@@ -1,1 +1,1 @@',
      `-${longOld}`,
      `+${longNew}`
    ].join('\n')

    rerender(
      <GitDiffViewer
        request={{ kind: 'unstaged', path: 'docs/guide.md', status: 'M' }}
        viewMode="side-by-side"
        state={{ status: 'loaded', diff: makeDiff({ rawPatch: longPatch }) }}
        onChangeViewMode={vi.fn()}
        onOpenFile={vi.fn()}
      />
    )

    const longMarks = Array.from(container.querySelectorAll('mark.git-diff-word-highlight'))
    expect(longMarks.map((el) => el.textContent)).toEqual([longOld, longNew])
  })

  it('applies extension-based syntax highlighting in both modes and falls back to plain text for unknown extensions or overly long lines', () => {
    const tsPatch = [
      'diff --git a/src/example.ts b/src/example.ts',
      '--- a/src/example.ts',
      '+++ b/src/example.ts',
      '@@ -1,2 +1,2 @@',
      '-const title = "old"',
      '+const title = "new"',
      ' export default title'
    ].join('\n')

    const { container, rerender } = render(
      <GitDiffViewer
        request={{ kind: 'unstaged', path: 'src/example.ts', status: 'M' }}
        viewMode="side-by-side"
        state={{
          status: 'loaded',
          diff: makeDiff({ path: 'src/example.ts', rawPatch: tsPatch })
        }}
        onChangeViewMode={vi.fn()}
        onOpenFile={vi.fn()}
      />
    )

    expect(container.querySelectorAll('.tok-keyword').length).toBeGreaterThan(0)
    expect(container.querySelectorAll('.tok-string').length).toBeGreaterThan(0)

    rerender(
      <GitDiffViewer
        request={{ kind: 'unstaged', path: 'src/example.ts', status: 'M' }}
        viewMode="inline"
        state={{
          status: 'loaded',
          diff: makeDiff({ path: 'src/example.ts', rawPatch: tsPatch })
        }}
        onChangeViewMode={vi.fn()}
        onOpenFile={vi.fn()}
      />
    )

    expect(container.querySelectorAll('.tok-keyword').length).toBeGreaterThan(0)
    expect(container.querySelectorAll('mark.git-diff-word-highlight').length).toBe(2)

    // Unsupported extension falls back to plain text
    rerender(
      <GitDiffViewer
        request={{ kind: 'unstaged', path: 'notes/data.unknownext', status: 'M' }}
        viewMode="inline"
        state={{
          status: 'loaded',
          diff: makeDiff({ path: 'notes/data.unknownext', rawPatch: tsPatch })
        }}
        onChangeViewMode={vi.fn()}
        onOpenFile={vi.fn()}
      />
    )

    expect(container.querySelectorAll('.tok-keyword').length).toBe(0)

    // Overly long line in supported file falls back to plain text for that line
    const hugeLine = `const x = "${'z'.repeat(2500)}"`
    const hugePatch = [
      'diff --git a/src/example.ts b/src/example.ts',
      '--- a/src/example.ts',
      '+++ b/src/example.ts',
      '@@ -1,1 +1,1 @@',
      ` ${hugeLine}`
    ].join('\n')

    rerender(
      <GitDiffViewer
        request={{ kind: 'unstaged', path: 'src/example.ts', status: 'M' }}
        viewMode="inline"
        state={{
          status: 'loaded',
          diff: makeDiff({ path: 'src/example.ts', rawPatch: hugePatch })
        }}
        onChangeViewMode={vi.fn()}
        onOpenFile={vi.fn()}
      />
    )

    expect(container.querySelectorAll('.tok-keyword').length).toBe(0)
  })

  it('supports optional header file navigation callbacks and disables 파일 열기 for deleted files', async () => {
    const user = userEvent.setup()
    const onPrevFile = vi.fn()
    const onNextFile = vi.fn()

    const { rerender } = render(
      <GitDiffViewer
        request={{ kind: 'staged', path: 'docs/guide.md', status: 'M' }}
        viewMode="side-by-side"
        state={{ status: 'loaded', diff: makeDiff() }}
        onChangeViewMode={vi.fn()}
        onOpenFile={vi.fn()}
      />
    )

    expect(screen.queryByRole('button', { name: '이전 파일' })).toBeNull()
    expect(screen.queryByRole('button', { name: '다음 파일' })).toBeNull()

    rerender(
      <GitDiffViewer
        request={{
          kind: 'branch-compare',
          baseRef: 'main',
          compareRef: 'feat/test',
          mode: 'three-dot',
          path: 'docs/deleted.md',
          status: 'D'
        }}
        viewMode="side-by-side"
        state={{
          status: 'loaded',
          diff: makeDiff({ path: 'docs/deleted.md', status: 'D', existsInWorkspace: false })
        }}
        onChangeViewMode={vi.fn()}
        onOpenFile={vi.fn()}
        navigation={{
          currentIndex: 2,
          totalCount: 5,
          onPrevFile,
          onNextFile
        }}
      />
    )

    expect(screen.getByText('2 / 5')).toBeTruthy()
    const prevBtn = screen.getByRole('button', { name: '이전 파일' }) as HTMLButtonElement
    const nextBtn = screen.getByRole('button', { name: '다음 파일' }) as HTMLButtonElement
    expect(prevBtn.disabled).toBe(false)
    expect(nextBtn.disabled).toBe(false)

    await user.click(prevBtn)
    expect(onPrevFile).toHaveBeenCalledTimes(1)
    await user.click(nextBtn)
    expect(onNextFile).toHaveBeenCalledTimes(1)

    expect((screen.getByRole('button', { name: '파일 열기' }) as HTMLButtonElement).disabled).toBe(
      true
    )

    // Boundary disabled states
    rerender(
      <GitDiffViewer
        request={{ kind: 'staged', path: 'docs/guide.md', status: 'M' }}
        viewMode="side-by-side"
        state={{ status: 'loaded', diff: makeDiff() }}
        onChangeViewMode={vi.fn()}
        onOpenFile={vi.fn()}
        navigation={{
          currentIndex: 1,
          totalCount: 1,
          onPrevFile,
          onNextFile
        }}
      />
    )

    expect(screen.getByText('1 / 1')).toBeTruthy()
    expect((screen.getByRole('button', { name: '이전 파일' }) as HTMLButtonElement).disabled).toBe(
      true
    )
    expect((screen.getByRole('button', { name: '다음 파일' }) as HTMLButtonElement).disabled).toBe(
      true
    )
  })

  it('resolves bundled parsers synchronously in a single pass without triggering async reload', async () => {
    const loadSpy = vi.spyOn(diffSyntaxHighlight, 'loadDiffLanguageParser')
    const tsParseSpy = vi.spyOn(typescriptLanguage.parser, 'parse')

    const tsPatch = [
      'diff --git a/src/singlePass.ts b/src/singlePass.ts',
      '--- a/src/singlePass.ts',
      '+++ b/src/singlePass.ts',
      '@@ -1,1 +1,1 @@',
      '-const a = 1',
      '+const a = 2'
    ].join('\n')

    const { container } = render(
      <GitDiffViewer
        request={{ kind: 'unstaged', path: 'src/singlePass.ts', status: 'M' }}
        viewMode="side-by-side"
        state={{
          status: 'loaded',
          diff: makeDiff({ path: 'src/singlePass.ts', rawPatch: tsPatch })
        }}
        onChangeViewMode={vi.fn()}
        onOpenFile={vi.fn()}
      />
    )

    // Bundled parser is applied synchronously on initial render
    expect(container.querySelectorAll('.tok-keyword').length).toBeGreaterThan(0)
    const initialParseCount = tsParseSpy.mock.calls.length

    // Flush microtasks; no async parser load or second-pass re-parse should occur
    await act(async () => {
      await Promise.resolve()
    })

    expect(loadSpy).not.toHaveBeenCalled()
    expect(tsParseSpy.mock.calls.length).toBe(initialParseCount)

    loadSpy.mockRestore()
    tsParseSpy.mockRestore()
  })

  it('loads uncached dynamic parsers once without fallback parsing, then resolves synchronously from cache on subsequent renders', async () => {
    const rbPatch = [
      'diff --git a/scripts/build.rb b/scripts/build.rb',
      '--- a/scripts/build.rb',
      '+++ b/scripts/build.rb',
      '@@ -1,1 +1,1 @@',
      '-def hello(name)',
      '+def greet(name)'
    ].join('\n')

    const { container, unmount } = render(
      <GitDiffViewer
        request={{ kind: 'unstaged', path: 'scripts/build.rb', status: 'M' }}
        viewMode="inline"
        state={{
          status: 'loaded',
          diff: makeDiff({ path: 'scripts/build.rb', rawPatch: rbPatch })
        }}
        onChangeViewMode={vi.fn()}
        onOpenFile={vi.fn()}
      />
    )

    // Before async parser resolves: word highlights are present, no syntax tokens yet
    expect(container.querySelectorAll('mark.git-diff-word-highlight').length).toBe(2)

    // Wait for dynamic parser to load and apply syntax spans
    await vi.waitFor(() => {
      expect(container.querySelectorAll('.tok-keyword').length).toBeGreaterThan(0)
    })

    unmount()

    // Second render for another .rb file should resolve synchronously from cache without calling loadDiffLanguageParser
    const loadSpy = vi.spyOn(diffSyntaxHighlight, 'loadDiffLanguageParser')
    const { container: secondContainer } = render(
      <GitDiffViewer
        request={{ kind: 'unstaged', path: 'scripts/deploy.rb', status: 'M' }}
        viewMode="inline"
        state={{
          status: 'loaded',
          diff: makeDiff({ path: 'scripts/deploy.rb', rawPatch: rbPatch })
        }}
        onChangeViewMode={vi.fn()}
        onOpenFile={vi.fn()}
      />
    )

    expect(secondContainer.querySelectorAll('.tok-keyword').length).toBeGreaterThan(0)
    expect(loadSpy).not.toHaveBeenCalled()
    loadSpy.mockRestore()
  })

  it('memoizes syntax spans per line and parser so side-by-side context lines and mode switches do not re-parse', () => {
    const tsParseSpy = vi.spyOn(typescriptLanguage.parser, 'parse')
    const uniqueSuffix = `${Date.now()}_${Math.random().toString(36).slice(2)}`
    const contextLine = `const sharedContext_${uniqueSuffix} = true`
    const oldLine = `const oldVal_${uniqueSuffix} = 1`
    const newLine = `const newVal_${uniqueSuffix} = 2`

    const patch = [
      'diff --git a/src/memoTest.ts b/src/memoTest.ts',
      '--- a/src/memoTest.ts',
      '+++ b/src/memoTest.ts',
      '@@ -1,3 +1,3 @@',
      ` ${contextLine}`,
      `-${oldLine}`,
      `+${newLine}`
    ].join('\n')

    const diff = makeDiff({ path: 'src/memoTest.ts', rawPatch: patch })
    const request: GitDiffRequest = { kind: 'unstaged', path: 'src/memoTest.ts', status: 'M' }

    const { rerender } = render(
      <GitDiffViewer
        request={request}
        viewMode="side-by-side"
        state={{ status: 'loaded', diff }}
        onChangeViewMode={vi.fn()}
        onOpenFile={vi.fn()}
      />
    )

    // 1 parse for contextLine (shared across old/new), 1 for oldLine, 1 for newLine = 3
    expect(tsParseSpy).toHaveBeenCalledTimes(3)

    // Switching to inline and back should reuse cached spans with 0 additional parses
    rerender(
      <GitDiffViewer
        request={request}
        viewMode="inline"
        state={{ status: 'loaded', diff }}
        onChangeViewMode={vi.fn()}
        onOpenFile={vi.fn()}
      />
    )
    rerender(
      <GitDiffViewer
        request={request}
        viewMode="side-by-side"
        state={{ status: 'loaded', diff }}
        onChangeViewMode={vi.fn()}
        onOpenFile={vi.fn()}
      />
    )

    expect(tsParseSpy).toHaveBeenCalledTimes(3)
    tsParseSpy.mockRestore()
  })

  it('skips re-rendering via React.memo when props and navigation values are unchanged', () => {
    const request: GitDiffRequest = {
      kind: 'branch-compare',
      baseRef: 'main',
      compareRef: 'feat/test',
      mode: 'three-dot',
      path: 'docs/guide.md',
      status: 'M'
    }
    const state = { status: 'loaded' as const, diff: makeDiff() }
    const onChangeViewMode = vi.fn()
    const onOpenFile = vi.fn()
    const onPrevFile = vi.fn()
    const onNextFile = vi.fn()

    const { rerender } = render(
      <GitDiffViewer
        request={request}
        viewMode="side-by-side"
        state={state}
        onChangeViewMode={onChangeViewMode}
        onOpenFile={onOpenFile}
        navigation={{ currentIndex: 1, totalCount: 3, onPrevFile, onNextFile }}
      />
    )

    const spanSpy = vi.spyOn(diffSyntaxHighlight, 'getDiffLineSyntaxSpans')

    // Re-render parent with a fresh navigation object having identical values & callbacks
    rerender(
      <GitDiffViewer
        request={request}
        viewMode="side-by-side"
        state={state}
        onChangeViewMode={onChangeViewMode}
        onOpenFile={onOpenFile}
        navigation={{ currentIndex: 1, totalCount: 3, onPrevFile, onNextFile }}
      />
    )

    expect(spanSpy).not.toHaveBeenCalled()
    spanSpy.mockRestore()
  })

  it('renders small diffs directly without spacers and virtualizes large diffs in both side-by-side and inline modes', () => {
    // Small diff (<= 200 rows): all rows rendered directly, no spacer rows
    const smallPatch = makeLargePatch(20, 'src/small.ts')
    const { container, rerender } = render(
      <GitDiffViewer
        request={{ kind: 'unstaged', path: 'src/small.ts', status: 'M' }}
        viewMode="side-by-side"
        state={{
          status: 'loaded',
          diff: makeDiff({ path: 'src/small.ts', rawPatch: smallPatch })
        }}
        onChangeViewMode={vi.fn()}
        onOpenFile={vi.fn()}
      />
    )

    expect(container.querySelectorAll('tr.git-diff-spacer-row').length).toBe(0)
    expect(container.querySelectorAll('tr.git-diff-row').length).toBe(20)

    // Large diff (> 200 rows): side-by-side virtualizes rows & syntax parsing, even with clientHeight=0 fallback
    const largePatch = makeLargePatch(500, 'src/large.ts')
    const spanSpy = vi.spyOn(diffSyntaxHighlight, 'getDiffLineSyntaxSpans')

    rerender(
      <GitDiffViewer
        request={{ kind: 'unstaged', path: 'src/large.ts', status: 'M' }}
        viewMode="side-by-side"
        state={{
          status: 'loaded',
          diff: makeDiff({ path: 'src/large.ts', rawPatch: largePatch })
        }}
        onChangeViewMode={vi.fn()}
        onOpenFile={vi.fn()}
      />
    )

    const sideRenderedRows = container.querySelectorAll('tr.git-diff-row').length
    expect(sideRenderedRows).toBeGreaterThan(0)
    expect(sideRenderedRows).toBeLessThan(100)
    expect(container.querySelectorAll('tr.git-diff-spacer-row').length).toBeGreaterThan(0)
    expect(spanSpy.mock.calls.length).toBeLessThan(100)

    // Inline mode also virtualizes large diffs
    spanSpy.mockClear()
    rerender(
      <GitDiffViewer
        request={{ kind: 'unstaged', path: 'src/large.ts', status: 'M' }}
        viewMode="inline"
        state={{
          status: 'loaded',
          diff: makeDiff({ path: 'src/large.ts', rawPatch: largePatch })
        }}
        onChangeViewMode={vi.fn()}
        onOpenFile={vi.fn()}
      />
    )

    const inlineRenderedRows = container.querySelectorAll('tr.git-diff-row').length
    expect(inlineRenderedRows).toBeGreaterThan(0)
    expect(inlineRenderedRows).toBeLessThan(100)
    expect(container.querySelectorAll('tr.git-diff-spacer-row').length).toBeGreaterThan(0)
    expect(spanSpy.mock.calls.length).toBeLessThan(100)
    spanSpy.mockRestore()
  })

  it('updates visible window on scroll, preserves scrollTop across viewMode toggle, and resets scrollTop on file change', () => {
    const resizeObserver = installResizeObserverStub()
    try {
      const fileARequest: GitDiffRequest = { kind: 'unstaged', path: 'src/fileA.ts', status: 'M' }
      const fileAPatch = makeLargePatch(500, 'src/fileA.ts', 'alpha')
      const fileBRequest: GitDiffRequest = { kind: 'unstaged', path: 'src/fileB.ts', status: 'M' }
      const fileBPatch = makeLargePatch(500, 'src/fileB.ts', 'beta')

      const { rerender } = render(
        <GitDiffViewer
          request={fileARequest}
          viewMode="side-by-side"
          state={{
            status: 'loaded',
            diff: makeDiff({ path: 'src/fileA.ts', rawPatch: fileAPatch })
          }}
          onChangeViewMode={vi.fn()}
          onOpenFile={vi.fn()}
        />
      )

      const scrollEl = screen.getByTestId('diff-side-by-side')
      const scrollStub = installScrollContainerStub(scrollEl, {
        clientHeight: 220,
        initialScrollTop: 0,
        getScrollHeight: () => 501 * 22
      })
      resizeObserver.trigger()

      expect(screen.getByText(matchDiffLineText('const alpha_1 = 1'))).toBeTruthy()
      expect(screen.queryByText(matchDiffLineText('const alpha_250 = 250'))).toBeNull()

      // Scroll to middle of the diff
      act(() => {
        scrollStub.setScrollTop(5500)
        fireEvent.scroll(scrollEl)
      })

      expect(screen.getByText(matchDiffLineText('const alpha_250 = 250'))).toBeTruthy()
      expect(screen.queryByText(matchDiffLineText('const alpha_1 = 1'))).toBeNull()

      // Switching side-by-side <-> inline on the same file preserves scrollTop
      rerender(
        <GitDiffViewer
          request={fileARequest}
          viewMode="inline"
          state={{
            status: 'loaded',
            diff: makeDiff({ path: 'src/fileA.ts', rawPatch: fileAPatch })
          }}
          onChangeViewMode={vi.fn()}
          onOpenFile={vi.fn()}
        />
      )

      expect(screen.getByTestId('diff-inline').scrollTop).toBe(5500)
      expect(screen.getByText(matchDiffLineText('const alpha_250 = 250'))).toBeTruthy()

      // Switching to a different file resets scrollTop to 0
      rerender(
        <GitDiffViewer
          request={fileBRequest}
          viewMode="inline"
          state={{
            status: 'loaded',
            diff: makeDiff({ path: 'src/fileB.ts', rawPatch: fileBPatch })
          }}
          onChangeViewMode={vi.fn()}
          onOpenFile={vi.fn()}
        />
      )

      expect(scrollStub.getScrollTop()).toBe(0)
      expect(screen.getByText(matchDiffLineText('const beta_1 = 1'))).toBeTruthy()
    } finally {
      resizeObserver.restore()
    }
  })

  it('adjusts spacer heights from measured wrapped-row heights via ResizeObserver', () => {
    const resizeObserver = installResizeObserverStub()
    try {
      const lines = [
        'diff --git a/src/wrapped.ts b/src/wrapped.ts',
        '--- a/src/wrapped.ts',
        '+++ b/src/wrapped.ts',
        '@@ -1,300 +1,300 @@'
      ]
      for (let i = 1; i <= 300; i += 1) {
        lines.push(`+const wrappedLine${i} = "${'x'.repeat(20)}"`)
      }

      const { container } = render(
        <GitDiffViewer
          request={{ kind: 'unstaged', path: 'src/wrapped.ts', status: 'M' }}
          viewMode="side-by-side"
          state={{
            status: 'loaded',
            diff: makeDiff({ path: 'src/wrapped.ts', rawPatch: lines.join('\n') })
          }}
          onChangeViewMode={vi.fn()}
          onOpenFile={vi.fn()}
        />
      )

      const scrollEl = screen.getByTestId('diff-side-by-side')
      const scrollStub = installScrollContainerStub(scrollEl, {
        clientHeight: 220,
        initialScrollTop: 0,
        getScrollHeight: () => 301 * 22 + 35
      })
      resizeObserver.trigger()

      // Scroll down slightly so row 1 is above the viewport (inside overscan)
      act(() => {
        scrollStub.setScrollTop(100)
        fireEvent.scroll(scrollEl)
      })

      const row1 = container.querySelector('tr[data-row-index="1"]') as HTMLElement
      expect(row1).toBeTruthy()
      // Row 1 wraps to 57px (35px taller than default 22px)
      mockElementBoundingRect(row1, { width: 400, height: 57 })
      resizeObserver.trigger()

      // Scroll compensation should shift scrollTop by +35px to prevent visual jump
      expect(scrollStub.getScrollTop()).toBe(135)

      // Scroll further down past overscan so top spacer includes measured row 1
      act(() => {
        scrollStub.setScrollTop(2000)
        fireEvent.scroll(scrollEl)
      })

      const topSpacerTd = container.querySelector(
        'tr.git-diff-spacer-row td'
      ) as HTMLTableCellElement | null
      expect(topSpacerTd).toBeTruthy()
      // Top spacer height reflects the extra 35px from row 1 (35 mod 22 === 13)
      const spacerHeight = parseFloat(topSpacerTd!.style.height)
      expect(spacerHeight % 22).toBe(13)
      expect(spacerHeight).toBeGreaterThan(0)
    } finally {
      resizeObserver.restore()
    }
  })

  it('renders side-by-side split resizer only in side-by-side mode and supports drag, double-click reset, and keyboard arrows', () => {
    const resizeObserver = installResizeObserverStub()
    try {
      const onChangeSplitRatio = vi.fn()
      const { container, rerender } = render(
        <GitDiffViewer
          request={{ kind: 'staged', path: 'docs/guide.md', status: 'M' }}
          viewMode="side-by-side"
          state={{ status: 'loaded', diff: makeDiff() }}
          onChangeSplitRatio={onChangeSplitRatio}
          onChangeViewMode={vi.fn()}
          onOpenFile={vi.fn()}
        />
      )

      const scrollEl = screen.getByTestId('diff-side-by-side')
      mockElementBoundingRect(scrollEl, { width: 1000, height: 400 })
      const tableEl = container.querySelector('table.git-diff-table--split') as HTMLElement
      mockElementBoundingRect(tableEl, { width: 1000, height: 200 })
      resizeObserver.trigger()

      const resizer = screen.getByRole('separator', { name: 'Diff 좌우 비교 비율 조절' })
      expect(resizer.getAttribute('aria-valuenow')).toBe('50')

      const codeCols = container.querySelectorAll('col.git-diff-col-code')
      expect(codeCols).toHaveLength(2)
      expect((codeCols[0] as HTMLElement).style.width).toBe('calc(50% - 48px)')
      expect((codeCols[1] as HTMLElement).style.width).toBe('calc(50% - 48px)')

      // Mouse drag to 65% with unified cursor lock & body class
      fireEvent.mouseDown(resizer, { clientX: 500 })
      expect(document.body.style.cursor).toBe('col-resize')
      expect(document.body).toHaveClass('is-resizing-diff-split')
      fireEvent.mouseMove(window, { clientX: 650 })
      fireEvent.mouseUp(window)
      expect(document.body.style.cursor).toBe('')
      expect(document.body).not.toHaveClass('is-resizing-diff-split')

      expect(onChangeSplitRatio).toHaveBeenLastCalledWith(0.65)
      expect(resizer.getAttribute('aria-valuenow')).toBe('65')
      expect((codeCols[0] as HTMLElement).style.width).toBe('calc(65% - 48px)')
      expect((codeCols[1] as HTMLElement).style.width).toBe('calc(35% - 48px)')

      // Keyboard ArrowRight (+5%) and ArrowLeft (-5%)
      fireEvent.keyDown(resizer, { key: 'ArrowRight' })
      expect(onChangeSplitRatio).toHaveBeenLastCalledWith(0.7)
      expect(resizer.getAttribute('aria-valuenow')).toBe('70')

      fireEvent.keyDown(resizer, { key: 'ArrowLeft' })
      expect(onChangeSplitRatio).toHaveBeenLastCalledWith(0.65)
      expect(resizer.getAttribute('aria-valuenow')).toBe('65')

      // Double-click resets to 50%
      fireEvent.doubleClick(resizer)
      expect(onChangeSplitRatio).toHaveBeenLastCalledWith(0.5)
      expect(resizer.getAttribute('aria-valuenow')).toBe('50')

      // Inline mode does not render the resizer
      rerender(
        <GitDiffViewer
          request={{ kind: 'staged', path: 'docs/guide.md', status: 'M' }}
          viewMode="inline"
          state={{ status: 'loaded', diff: makeDiff() }}
          onChangeSplitRatio={onChangeSplitRatio}
          onChangeViewMode={vi.fn()}
          onOpenFile={vi.fn()}
        />
      )
      expect(screen.queryByRole('separator', { name: 'Diff 좌우 비교 비율 조절' })).toBeNull()
    } finally {
      resizeObserver.restore()
    }
  })

  it('clamps split ratio to minimum side width on narrow containers', () => {
    const resizeObserver = installResizeObserverStub()
    try {
      const { container } = render(
        <GitDiffViewer
          request={{ kind: 'staged', path: 'docs/guide.md', status: 'M' }}
          viewMode="side-by-side"
          state={{ status: 'loaded', diff: makeDiff() }}
          onChangeViewMode={vi.fn()}
          onOpenFile={vi.fn()}
        />
      )

      const scrollEl = screen.getByTestId('diff-side-by-side')
      // 300px -> min side width 108px => [36%, 64%]
      mockElementBoundingRect(scrollEl, { width: 300, height: 400 })
      const tableEl = container.querySelector('table.git-diff-table--split') as HTMLElement
      mockElementBoundingRect(tableEl, { width: 300, height: 200 })
      resizeObserver.trigger()

      const resizer = screen.getByRole('separator', { name: 'Diff 좌우 비교 비율 조절' })
      expect(resizer.getAttribute('aria-valuemin')).toBe('36')
      expect(resizer.getAttribute('aria-valuemax')).toBe('64')

      fireEvent.mouseDown(resizer, { clientX: 150 })
      fireEvent.mouseMove(window, { clientX: 20 })
      fireEvent.mouseUp(window)

      expect(resizer.getAttribute('aria-valuenow')).toBe('36')
      const codeCols = container.querySelectorAll('col.git-diff-col-code')
      expect((codeCols[0] as HTMLElement).style.width).toBe('calc(36% - 48px)')
      expect((codeCols[1] as HTMLElement).style.width).toBe('calc(64% - 48px)')
    } finally {
      resizeObserver.restore()
    }
  })

  it('re-measures virtualized row heights when splitRatio changes without resetting scrollTop', () => {
    const resizeObserver = installResizeObserverStub()
    try {
      const patch = makeLargePatch(300, 'src/ratio-virtual.ts', 'ratioRow')
      const { container, rerender } = render(
        <GitDiffViewer
          request={{ kind: 'unstaged', path: 'src/ratio-virtual.ts', status: 'M' }}
          viewMode="side-by-side"
          splitRatio={0.5}
          state={{
            status: 'loaded',
            diff: makeDiff({ path: 'src/ratio-virtual.ts', rawPatch: patch })
          }}
          onChangeViewMode={vi.fn()}
          onOpenFile={vi.fn()}
        />
      )

      const scrollEl = screen.getByTestId('diff-side-by-side')
      const scrollStub = installScrollContainerStub(scrollEl, {
        clientHeight: 220,
        initialScrollTop: 0,
        getScrollHeight: () => 301 * 22
      })
      resizeObserver.trigger()

      act(() => {
        scrollStub.setScrollTop(100)
        fireEvent.scroll(scrollEl)
      })
      const row1Before = container.querySelector('tr[data-row-index="1"]') as HTMLElement
      expect(row1Before).toBeTruthy()
      mockElementBoundingRect(row1Before, { width: 400, height: 44 })
      resizeObserver.trigger()
      const scrollAfterInitialMeasure = scrollStub.getScrollTop()
      expect(scrollAfterInitialMeasure).toBe(122)

      // Changing splitRatio clears cached heights and re-measures without resetting scrollTop to 0
      rerender(
        <GitDiffViewer
          request={{ kind: 'unstaged', path: 'src/ratio-virtual.ts', status: 'M' }}
          viewMode="side-by-side"
          splitRatio={0.7}
          state={{
            status: 'loaded',
            diff: makeDiff({ path: 'src/ratio-virtual.ts', rawPatch: patch })
          }}
          onChangeViewMode={vi.fn()}
          onOpenFile={vi.fn()}
        />
      )

      expect(scrollStub.getScrollTop()).toBeGreaterThan(0)
    } finally {
      resizeObserver.restore()
    }
  })

  it('jumps to and highlights a distant target line in virtualized side-by-side and inline diff modes', () => {
    const resizeObserver = installResizeObserverStub()
    try {
      const largePatch = makeLargePatch(500, 'src/jumpTarget.ts', 'item')
      const request: GitDiffRequest = { kind: 'unstaged', path: 'src/jumpTarget.ts', status: 'M' }
      const diff = makeDiff({ path: 'src/jumpTarget.ts', rawPatch: largePatch })

      const { container, rerender } = render(
        <GitDiffViewer
          request={request}
          viewMode="side-by-side"
          state={{ status: 'loaded', diff }}
          onChangeViewMode={vi.fn()}
          onOpenFile={vi.fn()}
          jumpRequest={{ lineNumber: 350, nonce: 1 }}
        />
      )

      const scrollEl = screen.getByTestId('diff-side-by-side')
      const scrollStub = installScrollContainerStub(scrollEl, {
        clientHeight: 220,
        initialScrollTop: 0,
        getScrollHeight: () => 501 * 22
      })
      resizeObserver.trigger()

      expect(scrollStub.getScrollTop()).toBeGreaterThan(5000)
      const targetText = screen.getByText(matchDiffLineText('const item_350 = 350'))
      expect(targetText).toBeTruthy()
      expect(targetText.closest('tr')).toHaveClass('is-jump-highlight')

      // Inline mode jump to another distant line
      rerender(
        <GitDiffViewer
          request={request}
          viewMode="inline"
          state={{ status: 'loaded', diff }}
          onChangeViewMode={vi.fn()}
          onOpenFile={vi.fn()}
          jumpRequest={{ lineNumber: 420, nonce: 2 }}
        />
      )

      const inlineTargetText = screen.getByText(matchDiffLineText('const item_420 = 420'))
      expect(inlineTargetText).toBeTruthy()
      expect(inlineTargetText.closest('tr')).toHaveClass('is-jump-highlight')
      expect(container.querySelectorAll('tr.is-jump-highlight')).toHaveLength(1)
    } finally {
      resizeObserver.restore()
    }
  })

  it('highlights valid identifiers on Ctrl+hover (excluding keywords/comments/strings) and emits side-aware Ctrl+click navigation', () => {
    const patch = [
      'diff --git a/src/sample.ts b/src/sample.ts',
      '--- a/src/sample.ts',
      '+++ b/src/sample.ts',
      '@@ -1,1 +1,2 @@',
      '-const legacyVal = oldHelper()',
      '+const nextVal = newHelper() // ignoreComment',
      '+const label = "ignoredString"'
    ].join('\n')

    const onSymbolNavigate = vi.fn()
    const { container } = render(
      <GitDiffViewer
        request={{ kind: 'unstaged', path: 'src/sample.ts', status: 'M' }}
        viewMode="side-by-side"
        state={{
          status: 'loaded',
          diff: makeDiff({ path: 'src/sample.ts', rawPatch: patch })
        }}
        onChangeViewMode={vi.fn()}
        onOpenFile={vi.fn()}
        onSymbolNavigate={onSymbolNavigate}
      />
    )

    // Hovering keyword `const` with Ctrl does not mark hover target
    const constToken = screen.getAllByText('const')[0]
    fireEvent.mouseMove(constToken, { ctrlKey: true })
    expect(container.querySelector('.symbol-hover-target')).toBeNull()

    // Hovering comment or string with Ctrl does not mark hover target
    const commentToken = screen.getByText('// ignoreComment')
    fireEvent.mouseMove(commentToken, { ctrlKey: true })
    expect(container.querySelector('.symbol-hover-target')).toBeNull()

    const stringToken = screen.getByText('"ignoredString"')
    fireEvent.mouseMove(stringToken, { ctrlKey: true })
    expect(container.querySelector('.symbol-hover-target')).toBeNull()

    // Hovering valid identifier `oldHelper` with Ctrl marks `.symbol-hover-target`
    const oldHelperEl = screen.getByText('oldHelper')
    fireEvent.mouseMove(oldHelperEl, { ctrlKey: true })
    expect(container.querySelector('.symbol-hover-target')?.textContent).toBe('oldHelper')

    // Ctrl+Click on old-side `oldHelper` emits side: 'old'
    fireEvent.click(oldHelperEl, { ctrlKey: true })
    expect(onSymbolNavigate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        symbolName: 'oldHelper',
        lineNumber: 1,
        side: 'old'
      })
    )

    // Ctrl+Click on new-side `newHelper` emits side: 'new'
    const newHelperEl = screen.getByText('newHelper')
    fireEvent.click(newHelperEl, { ctrlKey: true })
    expect(onSymbolNavigate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        symbolName: 'newHelper',
        lineNumber: 1,
        side: 'new'
      })
    )
  })

  it('emits onSymbolContextMenu on right-click and onFindReferences on Shift+F12 for code identifiers', () => {
    const patch = ['@@ -1,1 +1,1 @@', '-const a = oldSym()', '+const b = newSym()'].join('\n')
    const onSymbolContextMenu = vi.fn()
    const onFindReferences = vi.fn()

    const { container } = render(
      <GitDiffViewer
        request={{ kind: 'unstaged', path: 'src/sample.ts', status: 'M' }}
        viewMode="side-by-side"
        state={{
          status: 'loaded',
          diff: makeDiff({ path: 'src/sample.ts', rawPatch: patch })
        }}
        onChangeViewMode={vi.fn()}
        onOpenFile={vi.fn()}
        onSymbolContextMenu={onSymbolContextMenu}
        onFindReferences={onFindReferences}
      />
    )

    const newSymEl = screen.getByText('newSym')
    fireEvent.contextMenu(newSymEl)
    expect(onSymbolContextMenu).toHaveBeenCalledWith(
      expect.objectContaining({
        symbolName: 'newSym',
        lineNumber: 1,
        side: 'new'
      })
    )

    const viewer = container.querySelector('.git-diff-viewer') as HTMLElement
    fireEvent.keyDown(viewer, { key: 'F12', shiftKey: true })
    expect(onFindReferences).toHaveBeenCalledWith(
      expect.objectContaining({
        symbolName: 'newSym',
        lineNumber: 1,
        side: 'new'
      })
    )
  })

  it('supports Ctrl+F Find Bar in side-by-side, inline, and virtualized diff views with selection auto-fill and distant match scroll', () => {
    const lines = ['@@ -1,260 +1,260 @@']
    lines.push(' const targetAlpha = 1')
    lines.push('-const TargetAlphaBeta = 2')
    lines.push('+const targetAlphaBeta = 2')
    for (let i = 4; i <= 250; i += 1) {
      lines.push(` const filler_${i} = ${i}`)
    }
    lines.push('+const distantTarget = targetAlpha')

    const patch = lines.join('\n')
    const diff = makeDiff({ path: 'src/largeFind.ts', rawPatch: patch })
    const request: GitDiffRequest = { kind: 'unstaged', path: 'src/largeFind.ts', status: 'M' }

    const { container, rerender } = render(
      <GitDiffViewer
        request={request}
        viewMode="side-by-side"
        state={{ status: 'loaded', diff }}
        onChangeViewMode={vi.fn()}
        onOpenFile={vi.fn()}
        isActive
      />
    )

    // Select "targetAlpha" in the first rendered code line
    const firstLineText = container.querySelector('.git-diff-line-text')
    expect(firstLineText).toBeTruthy()
    const walker = document.createTreeWalker(firstLineText!, NodeFilter.SHOW_TEXT)
    let textNode: Text | null = null
    while (walker.nextNode()) {
      const node = walker.currentNode as Text
      if (node.textContent?.includes('targetAlpha')) {
        textNode = node
        break
      }
    }
    expect(textNode).toBeTruthy()
    const range = document.createRange()
    const idx = textNode!.textContent!.indexOf('targetAlpha')
    range.setStart(textNode!, idx)
    range.setEnd(textNode!, idx + 'targetAlpha'.length)
    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)

    fireEvent.keyDown(window, { key: 'f', ctrlKey: true })
    const findInput = screen.getByLabelText('문서 내 검색어 입력') as HTMLInputElement
    expect(findInput.value).toBe('targetAlpha')

    // side-by-side: context line has old+new (2), delete+add pair has old+new (2), distant add line (1) => 5 matches
    expect(screen.getByText('1 / 5')).toBeTruthy()

    // Toggle wholeWord (ab): only exact 'targetAlpha' matches (old+new on line 1 + distant add = 3)
    fireEvent.click(screen.getByRole('button', { name: '단어 단위 (ab)' }))
    expect(screen.getByText('1 / 3')).toBeTruthy()

    // Navigate to match 3 (distant row 250) -> virtual scroll moves scrollTop > 0 and mounts distantTarget
    fireEvent.keyDown(findInput, { key: 'Enter' })
    fireEvent.keyDown(findInput, { key: 'Enter' })
    expect(screen.getByText('3 / 3')).toBeTruthy()
    const scrollEl = screen.getByTestId('diff-side-by-side')
    expect(scrollEl.scrollTop).toBeGreaterThan(0)
    expect(screen.getByText(/distantTarget/)).toBeTruthy()

    // Switch to inline mode while Find Bar is open -> matches recalculate for inline (1 on line 1 + 1 on distant = 2)
    rerender(
      <GitDiffViewer
        request={request}
        viewMode="inline"
        state={{ status: 'loaded', diff }}
        onChangeViewMode={vi.fn()}
        onOpenFile={vi.fn()}
        isActive
      />
    )
    expect(screen.getByText('2 / 2')).toBeTruthy()
    expect(container.querySelectorAll('.viewer-search-match').length).toBeGreaterThan(0)

    // Esc closes Find Bar and clears highlights
    fireEvent.keyDown(findInput, { key: 'Escape' })
    expect(screen.queryByLabelText('문서 내 검색어 입력')).toBeNull()
    expect(container.querySelectorAll('.viewer-search-match').length).toBe(0)
  })

  it('renders markdown side-by-side preview in rendered mode, keeps non-markdown toggle, and handles loading/error/binary/truncated/new/deleted states and splitter', async () => {
    const user = userEvent.setup()
    const onChangeViewMode = vi.fn()
    const onChangeSplitRatio = vi.fn()

    // 1. Non-markdown keeps [좌우 비교 | 인라인]
    const { rerender } = render(
      <GitDiffViewer
        request={{ kind: 'unstaged', path: 'src/app.ts', status: 'M' }}
        viewMode="side-by-side"
        state={{ status: 'loaded', diff: makeDiff({ path: 'src/app.ts' }) }}
        onChangeViewMode={onChangeViewMode}
      />
    )
    expect(screen.getByRole('button', { name: '좌우 비교' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '인라인' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '렌더링 비교' })).toBeNull()

    // 2. Markdown shows [원문 좌우 | 원문 인라인 | 렌더링 비교]
    const mdRequest: GitDiffRequest = { kind: 'staged', path: 'docs/guide.md', status: 'M' }
    rerender(
      <GitDiffViewer
        request={mdRequest}
        viewMode="side-by-side"
        state={{ status: 'loaded', diff: makeDiff() }}
        onChangeViewMode={onChangeViewMode}
      />
    )
    await user.click(screen.getByRole('button', { name: '렌더링 비교' }))
    expect(onChangeViewMode).toHaveBeenCalledWith('rendered')

    // 3. Loading state
    rerender(
      <GitDiffViewer
        request={mdRequest}
        viewMode="rendered"
        state={{ status: 'loaded', diff: makeDiff() }}
        contentsState={{ status: 'loading' }}
        onChangeViewMode={onChangeViewMode}
      />
    )
    expect(screen.getByText('Diff 불러오는 중...')).toBeTruthy()

    // 4. Error state
    rerender(
      <GitDiffViewer
        request={mdRequest}
        viewMode="rendered"
        state={{ status: 'loaded', diff: makeDiff() }}
        contentsState={{ status: 'error', errorMessage: '본문 로드 실패' }}
        onChangeViewMode={onChangeViewMode}
      />
    )
    expect(screen.getByRole('alert').textContent).toContain('본문 로드 실패')

    // 5. Binary state
    rerender(
      <GitDiffViewer
        request={mdRequest}
        viewMode="rendered"
        state={{ status: 'loaded', diff: makeDiff() }}
        contentsState={{
          status: 'loaded',
          contents: {
            oldContent: null,
            newContent: null,
            oldLabel: 'HEAD',
            newLabel: 'Staged',
            isBinary: true,
            isTruncated: false
          }
        }}
        onChangeViewMode={onChangeViewMode}
      />
    )
    expect(screen.getByText('바이너리 파일은 Diff 미리보기를 지원하지 않습니다.')).toBeTruthy()

    // 6. Loaded & truncated state with markdown content & splitter
    rerender(
      <GitDiffViewer
        request={mdRequest}
        viewMode="rendered"
        state={{ status: 'loaded', diff: makeDiff() }}
        contentsState={{
          status: 'loaded',
          contents: {
            oldContent: '# 이전 제목\n옛 문단',
            newContent: '# 새 제목\n새 문단',
            oldLabel: 'HEAD',
            newLabel: 'Staged',
            isBinary: false,
            isTruncated: true
          }
        }}
        splitRatio={0.65}
        onChangeSplitRatio={onChangeSplitRatio}
        onChangeViewMode={onChangeViewMode}
        theme="dark"
        documentPath="c:/wiki/docs/guide.md"
      />
    )
    expect(screen.getByRole('status').textContent).toContain('1MB')
    expect(screen.getByTestId('diff-rendered')).toBeTruthy()
    expect(screen.getByText('HEAD')).toBeTruthy()
    expect(screen.getAllByText('Staged').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText('이전 제목')).toBeTruthy()
    expect(screen.getByText('새 제목')).toBeTruthy()

    const renderedResizer = screen.getByRole('separator', { name: '렌더링 비교 좌우 비율 조절' })
    fireEvent.doubleClick(renderedResizer)
    expect(onChangeSplitRatio).toHaveBeenCalledWith(0.5)

    // 7. New file (oldContent: null) & Deleted file (newContent: null)
    rerender(
      <GitDiffViewer
        request={{ kind: 'unstaged', path: 'docs/new.md', status: '?' }}
        viewMode="rendered"
        state={{ status: 'loaded', diff: makeDiff({ path: 'docs/new.md', status: '?' }) }}
        contentsState={{
          status: 'loaded',
          contents: {
            oldContent: null,
            newContent: '# 새 문서',
            oldLabel: '없음',
            newLabel: 'Working Tree',
            isBinary: false,
            isTruncated: false
          }
        }}
        onChangeViewMode={onChangeViewMode}
      />
    )
    expect(screen.getByText(/이전 버전이 없습니다/)).toBeTruthy()
    expect(screen.getByText('새 문서')).toBeTruthy()

    rerender(
      <GitDiffViewer
        request={{ kind: 'staged', path: 'docs/del.md', status: 'D' }}
        viewMode="rendered"
        state={{ status: 'loaded', diff: makeDiff({ path: 'docs/del.md', status: 'D' }) }}
        contentsState={{
          status: 'loaded',
          contents: {
            oldContent: '# 삭제될 문서',
            newContent: null,
            oldLabel: 'HEAD',
            newLabel: 'Staged',
            isBinary: false,
            isTruncated: false
          }
        }}
        onChangeViewMode={onChangeViewMode}
      />
    )
    expect(screen.getByText('삭제될 문서')).toBeTruthy()
    expect(screen.getByText(/이후 버전이 없습니다/)).toBeTruthy()
  })

  it('renders collapsible frontmatter diff card, block/word highlights, and subheader change navigation in rendered mode', async () => {
    const user = userEvent.setup()
    const scrollIntoViewSpy = vi.fn()
    const originalScrollIntoView = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = scrollIntoViewSpy

    try {
      const mdRequest: GitDiffRequest = { kind: 'staged', path: 'docs/guide.md', status: 'M' }

      // 1. No frontmatter changes -> frontmatter card hidden
      const { container, rerender } = render(
        <GitDiffViewer
          request={mdRequest}
          viewMode="rendered"
          state={{
            status: 'loaded',
            diff: makeDiff({
              rawPatch: [
                'diff --git a/docs/guide.md b/docs/guide.md',
                '--- a/docs/guide.md',
                '+++ b/docs/guide.md',
                '@@ -1,3 +1,3 @@',
                ' # Title',
                ' ',
                '-Old word here.',
                '+New word here.'
              ].join('\n')
            })
          }}
          contentsState={{
            status: 'loaded',
            contents: {
              oldContent: '# Title\n\nOld word here.',
              newContent: '# Title\n\nNew word here.',
              oldLabel: 'HEAD',
              newLabel: 'Staged',
              isBinary: false,
              isTruncated: false
            }
          }}
          onChangeViewMode={vi.fn()}
        />
      )

      expect(container.querySelector('.git-diff-frontmatter-card')).toBeNull()
      expect(container.querySelectorAll('.md-diff-block--modified')).toHaveLength(2)
      expect(container.querySelectorAll('mark.md-diff-word-highlight')).toHaveLength(2)

      // 2. With frontmatter changes + 2 body changes -> frontmatter card shown & collapsible, change nav works
      const oldWithFm = [
        '---',
        'title: Before',
        'legacy: yes',
        '---',
        '',
        '# Heading',
        '',
        'First old paragraph.',
        '',
        'Second removed paragraph.'
      ].join('\n')

      const newWithFm = [
        '---',
        'title: After',
        'owner: Bob',
        '---',
        '',
        '# Heading',
        '',
        'First new paragraph.',
        '',
        'Second added paragraph.'
      ].join('\n')

      const patchWithFm = [
        'diff --git a/docs/guide.md b/docs/guide.md',
        '--- a/docs/guide.md',
        '+++ b/docs/guide.md',
        '@@ -7,4 +7,4 @@',
        ' ',
        '-First old paragraph.',
        '+First new paragraph.',
        ' ',
        '-Second removed paragraph.',
        '+Second added paragraph.'
      ].join('\n')

      rerender(
        <GitDiffViewer
          request={mdRequest}
          viewMode="rendered"
          state={{ status: 'loaded', diff: makeDiff({ rawPatch: patchWithFm }) }}
          contentsState={{
            status: 'loaded',
            contents: {
              oldContent: oldWithFm,
              newContent: newWithFm,
              oldLabel: 'HEAD',
              newLabel: 'Staged',
              isBinary: false,
              isTruncated: false
            }
          }}
          onChangeViewMode={vi.fn()}
        />
      )

      const fmCard = container.querySelector('.git-diff-frontmatter-card')
      expect(fmCard).toBeTruthy()
      const fmToggle = screen.getByRole('button', { name: /프론트매터 변경/ })
      expect(fmToggle).toHaveAttribute('aria-expanded', 'true')
      expect(fmCard?.textContent).toContain('title')
      expect(fmCard?.textContent).toContain('Before')
      expect(fmCard?.textContent).toContain('After')
      expect(fmCard?.textContent).toContain('legacy')
      expect(fmCard?.textContent).toContain('owner')

      // Collapse and re-expand
      await user.click(fmToggle)
      expect(fmToggle).toHaveAttribute('aria-expanded', 'false')
      expect(container.querySelector('.git-diff-frontmatter-list')).toBeNull()

      await user.click(fmToggle)
      expect(fmToggle).toHaveAttribute('aria-expanded', 'true')
      expect(container.querySelector('.git-diff-frontmatter-list')).toBeTruthy()

      // Subheader change navigation: 0 / 2 변경 -> ↓ -> 1 / 2 변경 -> ↓ -> 2 / 2 변경 -> ↑ -> 1 / 2 변경
      expect(screen.getByText('0 / 2 변경')).toBeTruthy()
      const nextChangeBtn = screen.getByRole('button', { name: '다음 변경' })
      const prevChangeBtn = screen.getByRole('button', { name: '이전 변경' })

      await user.click(nextChangeBtn)
      expect(screen.getByText('1 / 2 변경')).toBeTruthy()
      expect(container.querySelectorAll('.is-diff-focused')).toHaveLength(2)
      expect(scrollIntoViewSpy).toHaveBeenCalledWith(expect.objectContaining({ block: 'center' }))

      await user.click(nextChangeBtn)
      expect(screen.getByText('2 / 2 변경')).toBeTruthy()
      expect(container.querySelectorAll('[data-diff-change-index="1"].is-diff-focused')).toHaveLength(2)

      await user.click(prevChangeBtn)
      expect(screen.getByText('1 / 2 변경')).toBeTruthy()
      expect(container.querySelectorAll('[data-diff-change-index="0"].is-diff-focused')).toHaveLength(2)
    } finally {
      Element.prototype.scrollIntoView = originalScrollIntoView
    }
  })

  it('provides a default-ON 스크롤 동기화 toggle in rendered mode with rAF recursion guard and independent scroll when OFF', async () => {
    const user = userEvent.setup()
    const rafCallbacks: FrameRequestCallback[] = []
    let nextRafId = 1
    const rafSpy = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((cb: FrameRequestCallback) => {
        rafCallbacks.push(cb)
        return nextRafId++
      })
    const cancelRafSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})

    try {
      render(
        <GitDiffViewer
          request={{ kind: 'staged', path: 'docs/guide.md', status: 'M' }}
          viewMode="rendered"
          state={{ status: 'loaded', diff: makeDiff() }}
          contentsState={{
            status: 'loaded',
            contents: {
              oldContent: '# Old\n\nParagraph',
              newContent: '# New\n\nParagraph',
              oldLabel: 'HEAD',
              newLabel: 'Staged',
              isBinary: false,
              isTruncated: false
            }
          }}
          onChangeViewMode={vi.fn()}
        />
      )

      const syncToggle = screen.getByRole('button', { name: '스크롤 동기화' })
      expect(syncToggle).toHaveAttribute('aria-pressed', 'true')

      const oldPane = screen.getByTestId('diff-rendered-old')
      const newPane = screen.getByTestId('diff-rendered-new')

      const oldStub = installScrollContainerStub(oldPane, {
        clientHeight: 200,
        initialScrollTop: 0,
        getScrollHeight: () => 1000 // maxScroll = 800
      })
      const newStub = installScrollContainerStub(newPane, {
        clientHeight: 200,
        initialScrollTop: 0,
        getScrollHeight: () => 1400 // maxScroll = 1200
      })

      // Scroll old to 50% (400 / 800) -> new should sync to 50% (600 / 1200)
      act(() => {
        oldStub.setScrollTop(400)
        fireEvent.scroll(oldPane)
      })
      expect(newStub.getScrollTop()).toBe(600)
      expect(rafSpy).toHaveBeenCalledTimes(1)

      // Simulated echo scroll event on new while rAF guard is active must NOT recurse back to old
      act(() => {
        oldStub.setScrollTop(410) // change old slightly to prove new's echo doesn't overwrite it
        fireEvent.scroll(newPane)
      })
      expect(oldStub.getScrollTop()).toBe(410)

      // Flush rAF guard, then scroll new to 25% (300 / 1200) -> old should sync to 25% (200 / 800)
      act(() => {
        const pending = rafCallbacks.splice(0, rafCallbacks.length)
        pending.forEach((cb) => cb(16))
      })
      act(() => {
        newStub.setScrollTop(300)
        fireEvent.scroll(newPane)
      })
      expect(oldStub.getScrollTop()).toBe(200)

      // Flush rAF and toggle OFF -> scrolling old does NOT affect new
      act(() => {
        const pending = rafCallbacks.splice(0, rafCallbacks.length)
        pending.forEach((cb) => cb(32))
      })
      await user.click(syncToggle)
      expect(syncToggle).toHaveAttribute('aria-pressed', 'false')

      act(() => {
        oldStub.setScrollTop(700)
        fireEvent.scroll(oldPane)
      })
      expect(newStub.getScrollTop()).toBe(300)
    } finally {
      rafSpy.mockRestore()
      cancelRafSpy.mockRestore()
    }
  })

  it('supports Ctrl+F Find Bar in rendered mode across both panes, cycles active match with Enter/Shift+Enter, and scrolls target pane', async () => {
    const user = userEvent.setup()
    const scrollIntoViewSpy = vi.fn()
    const originalScrollIntoView = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = scrollIntoViewSpy

    try {
      const { container } = render(
        <GitDiffViewer
          request={{ kind: 'staged', path: 'docs/guide.md', status: 'M' }}
          viewMode="rendered"
          state={{ status: 'loaded', diff: makeDiff() }}
          contentsState={{
            status: 'loaded',
            contents: {
              oldContent: '# Guide\n\nFirst alpha item.\n\nSecond alpha item.',
              newContent: '# Guide\n\nUpdated alpha item.\n\nOnly new beta.',
              oldLabel: 'HEAD',
              newLabel: 'Staged',
              isBinary: false,
              isTruncated: false
            }
          }}
          onChangeViewMode={vi.fn()}
          isActive
        />
      )

      // Open Find Bar with Ctrl+F and search for "alpha" (2 in old, 1 in new => 3 total)
      fireEvent.keyDown(window, { key: 'f', ctrlKey: true })
      const findInput = screen.getByLabelText('문서 내 검색어 입력') as HTMLInputElement
      await user.type(findInput, 'alpha')

      expect(screen.getByText('1 / 3')).toBeTruthy()
      const oldPane = screen.getByTestId('diff-rendered-old')
      const newPane = screen.getByTestId('diff-rendered-new')

      expect(oldPane.querySelectorAll('mark[data-search-match-index]')).toHaveLength(2)
      expect(newPane.querySelectorAll('mark[data-search-match-index]')).toHaveLength(1)
      expect(
        oldPane
          .querySelector('mark[data-search-match-index="0"]')
          ?.classList.contains('preview-search-match-active')
      ).toBe(true)
      expect(newPane.querySelector('mark.preview-search-match-active')).toBeNull()

      // Enter -> 2 / 3 (still in old pane, index 1)
      scrollIntoViewSpy.mockClear()
      fireEvent.keyDown(findInput, { key: 'Enter' })
      expect(screen.getByText('2 / 3')).toBeTruthy()
      expect(
        oldPane
          .querySelector('mark[data-search-match-index="1"]')
          ?.classList.contains('preview-search-match-active')
      ).toBe(true)
      expect(scrollIntoViewSpy).toHaveBeenCalled()

      // Enter -> 3 / 3 (crosses into new pane, index 0)
      scrollIntoViewSpy.mockClear()
      fireEvent.keyDown(findInput, { key: 'Enter' })
      expect(screen.getByText('3 / 3')).toBeTruthy()
      expect(oldPane.querySelector('mark.preview-search-match-active')).toBeNull()
      expect(
        newPane
          .querySelector('mark[data-search-match-index="0"]')
          ?.classList.contains('preview-search-match-active')
      ).toBe(true)
      expect(scrollIntoViewSpy).toHaveBeenCalled()

      // Shift+Enter -> back to 2 / 3 (old pane, index 1)
      fireEvent.keyDown(findInput, { key: 'Enter', shiftKey: true })
      expect(screen.getByText('2 / 3')).toBeTruthy()
      expect(
        oldPane
          .querySelector('mark[data-search-match-index="1"]')
          ?.classList.contains('preview-search-match-active')
      ).toBe(true)

      // Next/Prev buttons also cycle
      await user.click(screen.getByRole('button', { name: '다음 일치' }))
      expect(screen.getByText('3 / 3')).toBeTruthy()
      expect(container.querySelectorAll('mark.preview-search-match-active')).toHaveLength(1)

      await user.click(screen.getByRole('button', { name: '이전 일치' }))
      expect(screen.getByText('2 / 3')).toBeTruthy()
      expect(
        oldPane
          .querySelector('mark[data-search-match-index="1"]')
          ?.classList.contains('preview-search-match-active')
      ).toBe(true)
    } finally {
      Element.prototype.scrollIntoView = originalScrollIntoView
    }
  })

  it('falls back to side-by-side source patch, virtual scroll, search, and split divider when a non-markdown diff receives viewMode="rendered"', async () => {
    const user = userEvent.setup()
    const onChangeSplitRatio = vi.fn()
    const lines = ['diff --git a/src/fallback.ts b/src/fallback.ts', '--- a/src/fallback.ts', '+++ b/src/fallback.ts', '@@ -1,260 +1,260 @@']
    lines.push('-const legacyNeedle = 1')
    lines.push('+const currentNeedle = 2')
    for (let i = 2; i <= 250; i += 1) {
      lines.push(` const filler_${i} = ${i}`)
    }
    lines.push('+const distantNeedle = currentNeedle')

    const { container } = render(
      <GitDiffViewer
        request={{ kind: 'unstaged', path: 'src/fallback.ts', status: 'M' }}
        viewMode="rendered"
        state={{
          status: 'loaded',
          diff: makeDiff({ path: 'src/fallback.ts', rawPatch: lines.join('\n') })
        }}
        onChangeSplitRatio={onChangeSplitRatio}
        onChangeViewMode={vi.fn()}
        isActive
      />
    )

    // Header reflects effective side-by-side source mode without rendered button
    expect(screen.getByRole('button', { name: '좌우 비교' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: '인라인' }).getAttribute('aria-pressed')).toBe('false')
    expect(screen.queryByRole('button', { name: '렌더링 비교' })).toBeNull()

    // Renders side-by-side source table (not blank screen, not diff-inline)
    expect(screen.getByTestId('diff-side-by-side')).toBeTruthy()
    expect(screen.queryByTestId('diff-inline')).toBeNull()
    expect(screen.queryByTestId('diff-rendered')).toBeNull()
    expect(screen.getByText(matchDiffLineText('const legacyNeedle = 1'))).toBeTruthy()
    expect(screen.getByText(matchDiffLineText('const currentNeedle = 2'))).toBeTruthy()

    // Virtual scroll spacers are active for large source patch
    expect(container.querySelectorAll('tr.git-diff-spacer-row').length).toBeGreaterThan(0)

    // Split divider is rendered and interactive
    const resizer = screen.getByRole('separator', { name: 'Diff 좌우 비교 비율 조절' })
    fireEvent.keyDown(resizer, { key: 'ArrowRight' })
    expect(onChangeSplitRatio).toHaveBeenLastCalledWith(0.55)

    // Find Bar searches the source patch and scrolls to a distant match
    fireEvent.keyDown(window, { key: 'f', ctrlKey: true })
    const findInput = screen.getByLabelText('문서 내 검색어 입력') as HTMLInputElement
    await user.type(findInput, 'currentNeedle')
    expect(screen.getByText('1 / 2')).toBeTruthy()

    fireEvent.keyDown(findInput, { key: 'Enter' })
    expect(screen.getByText('2 / 2')).toBeTruthy()
    expect(screen.getByTestId('diff-side-by-side').scrollTop).toBeGreaterThan(0)
    expect(screen.getByText(/distantNeedle/)).toBeTruthy()
  })

  it('preserves uncontrolled Find Bar query and open state when switching between source and rendered markdown modes', async () => {
    const user = userEvent.setup()
    const mdRequest: GitDiffRequest = { kind: 'staged', path: 'docs/guide.md', status: 'M' }
    const diff = makeDiff({
      rawPatch: [
        'diff --git a/docs/guide.md b/docs/guide.md',
        '--- a/docs/guide.md',
        '+++ b/docs/guide.md',
        '@@ -1,2 +1,2 @@',
        '-alpha old',
        '+alpha new',
        ' alpha shared'
      ].join('\n')
    })
    const contentsState = {
      status: 'loaded' as const,
      contents: {
        oldContent: '# Guide\n\nalpha old\n\nalpha shared',
        newContent: '# Guide\n\nalpha new\n\nalpha shared',
        oldLabel: 'HEAD',
        newLabel: 'Staged',
        isBinary: false,
        isTruncated: false
      }
    }

    const { rerender } = render(
      <GitDiffViewer
        request={mdRequest}
        viewMode="side-by-side"
        state={{ status: 'loaded', diff }}
        contentsState={contentsState}
        onChangeViewMode={vi.fn()}
        isActive
      />
    )

    fireEvent.keyDown(window, { key: 'f', ctrlKey: true })
    const findInput = screen.getByLabelText('문서 내 검색어 입력') as HTMLInputElement
    await user.type(findInput, 'alpha')
    // side-by-side: old delete (1) + new add (1) + shared old/new (2) = 4
    expect(screen.getByText('1 / 4')).toBeTruthy()

    // Switch to rendered mode without external findControl: Find Bar stays open with recalculated matches
    rerender(
      <GitDiffViewer
        request={mdRequest}
        viewMode="rendered"
        state={{ status: 'loaded', diff }}
        contentsState={contentsState}
        onChangeViewMode={vi.fn()}
        isActive
      />
    )
    expect((screen.getByLabelText('문서 내 검색어 입력') as HTMLInputElement).value).toBe('alpha')
    // rendered: 2 in old + 2 in new = 4
    expect(screen.getByText('1 / 4')).toBeTruthy()
    expect(screen.getByTestId('diff-rendered-old').querySelectorAll('mark[data-search-match-index]')).toHaveLength(2)
    expect(screen.getByTestId('diff-rendered-new').querySelectorAll('mark[data-search-match-index]')).toHaveLength(2)

    // Switch back to inline mode: Find Bar stays open and matches recalculate for inline (3)
    rerender(
      <GitDiffViewer
        request={mdRequest}
        viewMode="inline"
        state={{ status: 'loaded', diff }}
        contentsState={contentsState}
        onChangeViewMode={vi.fn()}
        isActive
      />
    )
    expect((screen.getByLabelText('문서 내 검색어 입력') as HTMLInputElement).value).toBe('alpha')
    expect(screen.getByText('1 / 3')).toBeTruthy()
  })
})
