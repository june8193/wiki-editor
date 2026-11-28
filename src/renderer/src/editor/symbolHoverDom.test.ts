// @vitest-environment jsdom
import { createElement } from 'react'
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { typescriptLanguage } from '@codemirror/lang-javascript'
import {
  getLineHoverRange,
  renderCodeViewerLine,
  type HoveredSymbolRange
} from './symbolHoverDom'

describe('symbolHoverDom code viewer line core', () => {
  it('matches hover range only for the exact lineNumber and side', () => {
    const sideHover: HoveredSymbolRange = {
      lineNumber: 12,
      side: 'new',
      columnStart: 6,
      columnEnd: 11,
      name: 'greet'
    }
    expect(getLineHoverRange(sideHover, 12, 'new')).toEqual({ columnStart: 6, columnEnd: 11 })
    expect(getLineHoverRange(sideHover, 12, 'old')).toBeNull()
    expect(getLineHoverRange(sideHover, 12, undefined)).toBeNull()
    expect(getLineHoverRange(sideHover, 13, 'new')).toBeNull()
    expect(getLineHoverRange(sideHover, null, 'new')).toBeNull()

    const singlePaneHover: HoveredSymbolRange = {
      lineNumber: 5,
      columnStart: 0,
      columnEnd: 4,
      name: 'main'
    }
    expect(getLineHoverRange(singlePaneHover, 5, undefined)).toEqual({
      columnStart: 0,
      columnEnd: 4
    })
    expect(getLineHoverRange(singlePaneHover, 5, 'old')).toBeNull()
  })

  it('combines syntax highlighting, symbol hover, word-diff, and find highlights', () => {
    const parser = typescriptLanguage.parser
    const lineText = 'const greet = 42'
    const node = renderCodeViewerLine({
      lineText,
      filePath: 'src/app.ts',
      syntaxParser: parser,
      lineNumber: 1,
      side: 'new',
      hoveredSymbol: {
        lineNumber: 1,
        side: 'new',
        columnStart: 6,
        columnEnd: 11,
        name: 'greet'
      },
      wordHighlights: [{ from: 6, to: 11 }],
      findHighlights: [{ from: 14, to: 16, isActive: true }]
    })

    const { container } = render(createElement('code', null, node))
    expect(container.querySelector('.tok-keyword')?.textContent).toBe('const')
    const hoveredWord = container.querySelector('mark.git-diff-word-highlight.symbol-hover-target')
    expect(hoveredWord?.textContent).toBe('greet')
    const activeFind = container.querySelector('mark.viewer-search-match.is-active')
    expect(activeFind?.textContent).toBe('42')
  })

  it('skips syntax highlighting when enableSyntaxHighlight is false', () => {
    const parser = typescriptLanguage.parser
    const node = renderCodeViewerLine({
      lineText: 'const x = 1',
      filePath: 'src/app.ts',
      syntaxParser: parser,
      lineNumber: 1,
      hoveredSymbol: null,
      enableSyntaxHighlight: false
    })

    const { container } = render(createElement('code', null, node))
    expect(container.querySelector('.tok-keyword')).toBeNull()
    expect(container.textContent).toBe('const x = 1')
  })
})
