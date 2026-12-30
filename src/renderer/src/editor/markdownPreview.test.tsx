import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WikiApi, WikiApiPartialStub } from '@shared/ipc'
import { MarkdownPreview } from '../components/MarkdownPreview'
import { installSvgCanvasStub } from '../test/svgCanvasStub'
import { createMermaidRenderer, type MermaidDriver } from './mermaidRenderer'
import { buildWikiAssetUrl } from '@shared/assets'
import { renderHighlightedCodeNodes, renderMarkdownToReact } from './markdownPreview'

describe('markdownPreview pipeline and XSS sanitization', () => {
  const originalWikiApi = (window as { wikiApi?: WikiApi }).wikiApi

  afterEach(() => {
    if (originalWikiApi === undefined) {
      delete (window as { wikiApi?: WikiApi }).wikiApi
    } else {
      window.wikiApi = originalWikiApi
    }
  })
  it('renders GFM headings, tables, task lists, code blocks, blockquotes, and safe links', () => {
    const md = [
      '# Main Heading',
      '',
      '> Blockquote line',
      '',
      '- [x] Completed task',
      '- [ ] Pending task',
      '',
      '| Feature | Status |',
      '| :--- | ---: |',
      '| Table | Ready |',
      '',
      '```ts',
      'const x = 1',
      '```',
      '',
      'Visit [Docs](https://example.com/docs) or [Mail](mailto:hi@example.com) or [Top](#main-heading).'
    ].join('\n')

    const { container } = render(<div>{renderMarkdownToReact(md)}</div>)

    expect(screen.getByRole('heading', { level: 1, name: 'Main Heading' })).toBeInTheDocument()
    expect(container.querySelector('blockquote')).toHaveTextContent('Blockquote line')

    const checkboxes = container.querySelectorAll('input[type="checkbox"]')
    expect(checkboxes).toHaveLength(2)
    expect((checkboxes[0] as HTMLInputElement).checked).toBe(true)
    expect((checkboxes[1] as HTMLInputElement).checked).toBe(false)

    const table = container.querySelector('table')
    expect(table).not.toBeNull()
    expect(table?.querySelectorAll('th')).toHaveLength(2)
    expect(table?.querySelector('td')).toHaveTextContent('Table')

    const codeBlock = container.querySelector('pre code.language-ts')
    expect(codeBlock).not.toBeNull()
    expect(codeBlock).toHaveTextContent('const x = 1')

    expect(screen.getByRole('link', { name: 'Docs' })).toHaveAttribute(
      'href',
      'https://example.com/docs'
    )
    expect(screen.getByRole('link', { name: 'Mail' })).toHaveAttribute(
      'href',
      'mailto:hi@example.com'
    )
    expect(screen.getByRole('link', { name: 'Top' })).toHaveAttribute('href', '#main-heading')
  })

  it('sanitizes dangerous HTML, script tags, event handlers, iframes, and unsafe URI schemes', () => {
    const maliciousMd = [
      '# Safe Title',
      '',
      '<script>alert("xss")</script>',
      '<iframe src="https://evil.example/embed"></iframe>',
      '<img src="https://example.com/ok.png" onerror="alert(1)" />',
      '<div onclick="alert(2)">Click text</div>',
      '<svg onload="alert(3)"><circle r="10" /></svg>',
      '',
      '[md-js](javascript:alert(1))',
      '<a href="javascript:alert(4)">raw-js</a>',
      '<a href="vbscript:msgbox(5)">vb-link</a>',
      '<a href="data:text/html,<script>alert(6)</script>">data-link</a>'
    ].join('\n')

    const { container } = render(<div>{renderMarkdownToReact(maliciousMd)}</div>)

    expect(screen.getByRole('heading', { level: 1, name: 'Safe Title' })).toBeInTheDocument()
    expect(container.querySelector('script')).toBeNull()
    expect(container.querySelector('iframe')).toBeNull()
    expect(container.querySelector('svg')).toBeNull()

    const img = container.querySelector('img')
    expect(img).not.toBeNull()
    expect(img!.getAttribute('onerror')).toBeNull()
    expect(img!.getAttribute('src')).toBe('https://example.com/ok.png')

    const html = container.innerHTML.toLowerCase()
    expect(html).not.toContain('onerror')
    expect(html).not.toContain('onclick')
    expect(html).not.toContain('onload')
    expect(html).not.toContain('javascript:')
    expect(html).not.toContain('vbscript:')
    expect(html).not.toContain('data:text/html')

    const links = container.querySelectorAll('a')
    for (const link of links) {
      expect(link.getAttribute('href')).toBeNull()
    }
  })

  it('prevents Electron in-window navigation when clicking external links in MarkdownPreview', () => {
    render(<MarkdownPreview content={'[External](https://example.com)'} scrollTop={0} />)
    const link = screen.getByRole('link', { name: 'External' })
    const wasNotPrevented = fireEvent.click(link)
    expect(wasNotPrevented).toBe(false)
  })

  it('renders an empty placeholder when markdown content is whitespace-only', () => {
    render(<MarkdownPreview content={'   \n\t  '} scrollTop={0} />)
    expect(screen.getByText('미리 볼 내용이 없습니다.')).toBeInTheDocument()
  })

  it('restores non-zero scrollTop and notifies onScrollTopChange when scrolled', () => {
    const onScrollTopChange = vi.fn()
    const { rerender } = render(
      <MarkdownPreview
        content={'# Title\n\nParagraph'}
        scrollTop={120}
        onScrollTopChange={onScrollTopChange}
      />
    )

    const preview = screen.getByTestId('document-editor') as HTMLDivElement
    expect(preview.scrollTop).toBe(120)

    rerender(
      <MarkdownPreview
        content={'# Title\n\nParagraph'}
        scrollTop={240}
        onScrollTopChange={onScrollTopChange}
      />
    )
    expect(preview.scrollTop).toBe(240)

    preview.scrollTop = 305
    fireEvent.scroll(preview)
    expect(onScrollTopChange).toHaveBeenCalledWith(305)
  })

  it('renders mermaid code blocks via MermaidDiagram with theme sync and error isolation while still sanitizing raw <svg>', async () => {
    const driver: MermaidDriver = {
      initialize: vi.fn(),
      render: vi.fn(async (_id, text) => {
        if (text.includes('invalid')) {
          throw new Error('Bad mermaid syntax')
        }
        return { svg: '<svg><g><text>Flow OK</text></g></svg>' }
      })
    }
    const renderer = createMermaidRenderer(driver)
    const md = [
      '# Diagram Doc',
      '',
      '```mermaid',
      'graph TD',
      '  A --> B',
      '```',
      '',
      '```mermaid',
      'invalid diagram',
      '```',
      '',
      '<svg onload="alert(1)"><circle r="5" /></svg>'
    ].join('\n')

    const { container, rerender } = render(
      <MarkdownPreview
        content={md}
        scrollTop={0}
        theme="light"
        mermaidRenderer={renderer}
      />
    )

    expect(await screen.findByTestId('mermaid-svg')).toHaveTextContent('Flow OK')
    const diagrams = screen.getAllByTestId('mermaid-diagram')
    expect(diagrams).toHaveLength(2)
    expect(diagrams[0]).toHaveAttribute('data-mermaid-theme', 'default')
    expect(screen.getByRole('alert')).toHaveTextContent('Bad mermaid syntax')
    expect(screen.getByRole('alert')).toHaveTextContent('invalid diagram')
    // Raw HTML <svg onload> outside fenced mermaid block must still be stripped by rehype-sanitize
    const nonActionCircles = Array.from(container.querySelectorAll('circle')).filter(
      (element) => !element.closest('.mermaid-action-bar')
    )
    expect(nonActionCircles).toHaveLength(0)

    rerender(
      <MarkdownPreview
        content={md}
        scrollTop={0}
        theme="dark"
        mermaidRenderer={renderer}
      />
    )
    await act(async () => {
      await Promise.resolve()
    })
    expect(driver.initialize).toHaveBeenLastCalledWith(
      expect.objectContaining({ theme: 'dark' })
    )
    expect(container.querySelector('[data-mermaid-theme="dark"]')).not.toBeNull()
  })

  it('renders plain heading text with anchor IDs and scrolls on TOC anchor click or scrollRequest', () => {
    const md = [
      '- [Intro](#intro)',
      '- [Details](#1-details)',
      '',
      '# Intro',
      '## **Sub** Topic',
      '### 1. Details'
    ].join('\n')

    const scrollIntoViewMock = vi.fn()
    const origScrollIntoView = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = scrollIntoViewMock

    try {
      const { container, rerender } = render(
        <MarkdownPreview
          content={md}
          scrollTop={0}
          theme="light"
        />
      )

      const h1 = container.querySelector('h1')!
      const h2 = container.querySelector('h2')!
      const h3 = container.querySelector('h3')!
      expect(h1).toHaveTextContent('Intro')
      expect(h1).toHaveAttribute('id', 'intro')
      expect(h1.querySelector('.heading-number')).toBeNull()
      expect(h2).toHaveTextContent('Sub Topic')
      expect(h2).toHaveAttribute('id', 'sub-topic')
      expect(h2.querySelector('.heading-number')).toBeNull()
      expect(h3).toHaveTextContent('1. Details')
      expect(h3).toHaveAttribute('id', '1-details')
      expect(h3.querySelector('.heading-number')).toBeNull()

      // Accessible name preserves heading text
      expect(screen.getByRole('heading', { level: 1, name: 'Intro' })).toBeInTheDocument()

      // Clicking TOC anchor scrolls target heading into view
      fireEvent.click(screen.getByRole('link', { name: 'Intro' }))
      expect(scrollIntoViewMock).toHaveBeenCalledTimes(1)
      expect(scrollIntoViewMock.mock.instances[0]).toBe(h1)

      // Triggering scrollRequest scrolls the matching heading into view once
      rerender(
        <MarkdownPreview
          content={md}
          scrollTop={0}
          theme="light"
          scrollRequest={{ slug: 'sub-topic', index: 1, nonce: 1 }}
        />
      )
      expect(scrollIntoViewMock).toHaveBeenCalledTimes(2)
      expect(scrollIntoViewMock.mock.instances[1]).toBe(h2)

      // Rerendering with new scrollTop or content and the same scrollRequest object/nonce must NOT re-trigger scrolling
      scrollIntoViewMock.mockClear()
      rerender(
        <MarkdownPreview
          content={`${md}\n\nMore text`}
          scrollTop={120}
          theme="light"
          scrollRequest={{ slug: 'sub-topic', index: 1, nonce: 1 }}
        />
      )
      expect(scrollIntoViewMock).not.toHaveBeenCalled()
    } finally {
      Element.prototype.scrollIntoView = origScrollIntoView
    }
  })

  it('annotates top-level markdown blocks (including table wrapper and mermaid block) with 1-based source lines after sanitization without HTML spoofing', () => {
    const driver: MermaidDriver = {
      initialize: vi.fn(),
      render: vi.fn(async () => ({ svg: '<svg><text>Diagram</text></svg>' }))
    }
    const mermaidRenderer = createMermaidRenderer(driver)

    const md = [
      '# Main Heading',
      '',
      'First line of paragraph',
      'Second line of paragraph',
      '',
      '- Item 1',
      '- Item 2',
      '',
      '> Quote line 1',
      '> Quote line 2',
      '',
      '| Col A | Col B |',
      '| ----- | ----- |',
      '| Val 1 | Val 2 |',
      '',
      '```ts',
      'const a = 1',
      '```',
      '',
      '```mermaid',
      'graph TD',
      '  A --> B',
      '```',
      '',
      '<div data-source-line="999" data-source-end-line="1000">Raw Div</div>',
      '',
      'Inline <span data-source-line="888">spoof</span> text',
      '',
      '<div><p data-source-line="777">Nested</p></div>'
    ].join('\n')

    const { container } = render(
      <MarkdownPreview content={md} scrollTop={0} mermaidRenderer={mermaidRenderer} />
    )

    const heading = container.querySelector('h1')
    expect(heading).toHaveAttribute('data-source-line', '1')
    expect(heading).toHaveAttribute('data-source-end-line', '1')

    const paragraphs = container.querySelectorAll('p')
    expect(paragraphs[0]).toHaveAttribute('data-source-line', '3')
    expect(paragraphs[0]).toHaveAttribute('data-source-end-line', '4')

    const list = container.querySelector('ul')
    expect(list).toHaveAttribute('data-source-line', '6')
    expect(list).toHaveAttribute('data-source-end-line', '7')

    const quote = container.querySelector('blockquote')
    expect(quote).toHaveAttribute('data-source-line', '9')
    expect(quote).toHaveAttribute('data-source-end-line', '10')

    const tableWrapper = container.querySelector('.md-table-wrapper')
    expect(tableWrapper).toHaveAttribute('data-source-line', '12')
    expect(tableWrapper).toHaveAttribute('data-source-end-line', '14')
    expect(tableWrapper?.querySelector('table')).not.toHaveAttribute('data-source-line')

    const codeBlockWrapper = container.querySelector('.md-code-block')
    expect(codeBlockWrapper).toHaveAttribute('data-source-line', '16')
    expect(codeBlockWrapper).toHaveAttribute('data-source-end-line', '18')
    expect(codeBlockWrapper?.querySelector('pre')).not.toHaveAttribute('data-source-line')
    expect(codeBlockWrapper?.querySelector('pre')).not.toHaveAttribute('data-source-end-line')

    const mermaidBlock = screen.getByTestId('mermaid-diagram')
    expect(mermaidBlock).toHaveAttribute('data-source-line', '20')
    expect(mermaidBlock).toHaveAttribute('data-source-end-line', '23')

    // Raw HTML spoofed attributes must be stripped by sanitize and replaced/omitted accurately
    expect(container.querySelector('[data-source-line="999"]')).toBeNull()
    expect(container.querySelector('[data-source-end-line="1000"]')).toBeNull()
    expect(container.querySelector('[data-source-line="888"]')).toBeNull()
    expect(container.querySelector('[data-source-line="777"]')).toBeNull()

    const rawDiv = screen.getByText('Raw Div')
    expect(rawDiv).toHaveAttribute('data-source-line', '25')
    expect(rawDiv).toHaveAttribute('data-source-end-line', '25')

    const spoofSpan = screen.getByText('spoof')
    expect(spoofSpan).not.toHaveAttribute('data-source-line')
    expect(spoofSpan.closest('p')).toHaveAttribute('data-source-line', '27')
    expect(spoofSpan.closest('p')).toHaveAttribute('data-source-end-line', '27')

    const nestedP = screen.getByText('Nested')
    expect(nestedP).not.toHaveAttribute('data-source-line')
    expect(nestedP.parentElement).toHaveAttribute('data-source-line', '29')
    expect(nestedP.parentElement).toHaveAttribute('data-source-end-line', '29')
  })

  it('threads documentTitle through MarkdownPreview context to MermaidDiagram save actions and falls back to mermaid-diagram when omitted', async () => {
    const canvasStub = installSvgCanvasStub()

    try {
      const saveFile = vi.fn(async () => ({ canceled: false, filePath: 'C:\\exports\\out' }))
      window.wikiApi = {
        diagram: {
          copyText: vi.fn(async () => {}),
          copyImage: vi.fn(async () => {}),
          saveFile
        }
      } satisfies WikiApiPartialStub as unknown as WikiApi

      const driver: MermaidDriver = {
        initialize: vi.fn(),
        render: vi.fn(async () => ({
          svg: '<svg viewBox="0 0 100 50"><g><text>Preview</text></g></svg>'
        }))
      }
      const renderer = createMermaidRenderer(driver)
      const md = ['```mermaid', 'graph TD', '  A --> B', '```'].join('\n')

      const { rerender } = render(
        <MarkdownPreview
          content={md}
          scrollTop={0}
          theme="light"
          documentTitle="API: <v2>."
          mermaidRenderer={renderer}
        />
      )

      await screen.findByTestId('mermaid-svg')
      fireEvent.click(screen.getByRole('button', { name: 'PNG 저장' }))
      await waitFor(() => {
        expect(saveFile).toHaveBeenCalledTimes(1)
      })
      expect(saveFile).toHaveBeenLastCalledWith(
        expect.objectContaining({
          format: 'png',
          suggestedName: 'API v2-diagram.png'
        })
      )

      rerender(
        <MarkdownPreview
          content={md}
          scrollTop={0}
          theme="light"
          mermaidRenderer={renderer}
        />
      )
      fireEvent.click(screen.getByRole('button', { name: 'SVG 저장' }))
      await waitFor(() => {
        expect(saveFile).toHaveBeenCalledTimes(2)
      })
      expect(saveFile).toHaveBeenLastCalledWith(
        expect.objectContaining({
          format: 'svg',
          suggestedName: 'mermaid-diagram.svg'
        })
      )
    } finally {
      canvasStub.restore()
    }
  })

  it('renders code block headers with formatted language labels, Plain Text fallback, copy button, and syntax highlighting', async () => {
    const copyText = vi.fn(async () => {})
    window.wikiApi = {
      diagram: {
        copyText,
        copyImage: vi.fn(async () => {}),
        saveFile: vi.fn(async () => ({ canceled: true }))
      }
    } satisfies WikiApiPartialStub as unknown as WikiApi

    const md = [
      'Inline `const notHighlighted = 1` remains inline.',
      '',
      '```c',
      'int main() {',
      '  return 0; // ok',
      '}',
      '```',
      '',
      '```c++',
      'std::string msg = "<script>alert(1)</script>";',
      '```',
      '',
      '```python',
      'def greet():',
      '    return "hi"',
      '```',
      '',
      '```',
      'plain block',
      '```',
      '',
      '```bash',
      '   ',
      '```',
      '',
      '```c',
      '```',
      '',
      '```c#',
      'var x = 1;',
      '```',
      '',
      '```node.js',
      'console.log(1)',
      '```',
      '',
      '<pre>\n  <code class="language-python">def hi(): return "ok"</code>\n</pre>',
      '',
      '<pre><code class="language-bad:evil">plain</code></pre>'
    ].join('\n')

    const { container } = render(<MarkdownPreview content={md} scrollTop={0} />)

    const blocks = screen.getAllByTestId('preview-code-block')
    expect(blocks).toHaveLength(10)

    const labels = blocks.map((block) =>
      block.querySelector('[data-testid="code-block-language-label"]')?.textContent
    )
    expect(labels).toEqual([
      'C',
      'C++',
      'Python',
      'Plain Text',
      'Bash',
      'C',
      'c#',
      'node.js',
      'Python',
      'Plain Text'
    ])

    // C block highlights keywords, types, numbers, and comments
    expect(blocks[0].querySelector('code')).toHaveClass('language-c')
    expect(blocks[0].querySelector('span.tok-type')).toHaveTextContent('int')
    expect(blocks[0].querySelector('span.tok-keyword')).toHaveTextContent('return')
    expect(blocks[0].querySelector('span.tok-comment')).toHaveTextContent('// ok')
    expect(blocks[0].querySelector('code')?.textContent).toBe('int main() {\n  return 0; // ok\n}')

    // C++ class survives sanitization and script text inside code stays escaped text
    expect(blocks[1].querySelector('code')).toHaveClass('language-c++')
    expect(container.querySelector('script')).toBeNull()
    expect(blocks[1].querySelector('span.tok-string')).toHaveTextContent('"<script>alert(1)</script>"')

    // Python block highlights def/return and strings
    expect(blocks[2].querySelector('span.tok-keyword')).toHaveTextContent('def')
    expect(blocks[2].querySelector('span.tok-string')).toHaveTextContent('"hi"')

    // Plain Text block renders no token spans
    expect(blocks[3].querySelectorAll('code span')).toHaveLength(0)
    expect(blocks[3].querySelector('code')?.textContent).toBe('plain block')

    // Inline code does not get wrapped in a code block header
    expect(container.querySelectorAll('p code')).toHaveLength(1)

    // Copy button copies block code and shows timed feedback; whitespace-only or empty blocks disable copy
    const cCopyBtn = blocks[0].querySelector('button[aria-label="코드 복사"]') as HTMLButtonElement
    const blankCopyBtn = blocks[4].querySelector('button[aria-label="코드 복사"]') as HTMLButtonElement
    const emptyCopyBtn = blocks[5].querySelector('button[aria-label="코드 복사"]') as HTMLButtonElement
    expect(blankCopyBtn).toBeDisabled()
    expect(emptyCopyBtn).toBeDisabled()

    // c# / node.js classes survive sanitization while invalid suffixes like language-bad:evil are stripped
    expect(blocks[6].querySelector('code')).toHaveClass('language-c#')
    expect(blocks[7].querySelector('code')).toHaveClass('language-node.js')
    expect(blocks[8].querySelector('span.tok-keyword')).toHaveTextContent('def')
    expect(blocks[9].querySelector('code')).not.toHaveAttribute('class')

    vi.useFakeTimers()
    try {
      await act(async () => {
        fireEvent.click(cCopyBtn)
        await Promise.resolve()
      })
      expect(copyText).toHaveBeenCalledWith('int main() {\n  return 0; // ok\n}')
      expect(cCopyBtn).toHaveTextContent('복사됨')

      // Copy failure clears stale feedback immediately
      copyText.mockRejectedValueOnce(new Error('clipboard unavailable'))
      await act(async () => {
        fireEvent.click(cCopyBtn)
        await Promise.resolve()
      })
      expect(cCopyBtn).toHaveTextContent('코드 복사')

      // Subsequent copy succeeds and resets after 1500ms
      await act(async () => {
        fireEvent.click(cCopyBtn)
        await Promise.resolve()
      })
      expect(cCopyBtn).toHaveTextContent('복사됨')

      act(() => {
        vi.advanceTimersByTime(1500)
      })
      expect(cCopyBtn).toHaveTextContent('코드 복사')
    } finally {
      vi.useRealTimers()
    }
  })

  it('renders highlighted React code nodes preserving exact characters and line breaks', () => {
    const code = 'def add(a, b):\n    # sum\n    return a + b < 10'
    const { container } = render(
      <pre>
        <code>{renderHighlightedCodeNodes(code, 'python')}</code>
      </pre>
    )

    const codeEl = container.querySelector('code')!
    expect(codeEl.textContent).toBe(code)
    expect(codeEl.querySelector('span.tok-keyword')).toHaveTextContent('def')
    expect(codeEl.querySelector('span.tok-comment')).toHaveTextContent('# sum')

    const { container: plainContainer } = render(
      <pre>
        <code>{renderHighlightedCodeNodes('raw <text>', '')}</code>
      </pre>
    )
    expect(plainContainer.querySelector('code')?.textContent).toBe('raw <text>')
    expect(plainContainer.querySelectorAll('span')).toHaveLength(0)
  })
})

describe('markdownPreview local image rendering', () => {
  it('rewrites relative markdown and HTML images to wiki-asset URLs after sanitization while keeping external URLs', () => {
    const documentPath = 'C:\\vault\\docs\\guide\\intro.md'
    const markdown = [
      '![local](./assets/pic.png)',
      '![parent](../shared/diagram.svg)',
      '![parens](<./assets/my pic (1).png>)',
      '<img src="./assets/html%20photo.webp" alt="html-img" onerror="alert(1)">',
      '![external](https://example.com/banner.png)'
    ].join('\n\n')

    const { container } = render(renderMarkdownToReact(markdown, { documentPath }))
    const images = Array.from(container.querySelectorAll('img'))

    expect(images.map((img) => img.getAttribute('alt'))).toEqual([
      'local',
      'parent',
      'parens',
      'html-img',
      'external'
    ])
    expect(images[0]?.getAttribute('src')).toBe(
      buildWikiAssetUrl('C:\\vault\\docs\\guide\\assets\\pic.png')
    )
    expect(images[1]?.getAttribute('src')).toBe(
      buildWikiAssetUrl('C:\\vault\\docs\\shared\\diagram.svg')
    )
    expect(images[2]?.getAttribute('src')).toBe(
      buildWikiAssetUrl('C:\\vault\\docs\\guide\\assets\\my pic (1).png')
    )
    expect(images[3]?.getAttribute('src')).toBe(
      buildWikiAssetUrl('C:\\vault\\docs\\guide\\assets\\html photo.webp')
    )
    expect(images[3]?.hasAttribute('onerror')).toBe(false)
    expect(images[4]?.getAttribute('src')).toBe('https://example.com/banner.png')
  })

  it('keeps relative image src untouched when documentPath is absent and blocks wiki-asset/javascript/data in markdown input', () => {
    const { container: scratchpadContainer } = render(
      renderMarkdownToReact('![local](./assets/pic.png)')
    )
    const scratchpadImg = scratchpadContainer.querySelector('img')
    expect(scratchpadImg?.getAttribute('src')).toBe('./assets/pic.png')

    const unsafeMarkdown = [
      '![direct-proto](wiki-asset://local/asset?path=C:/vault/secret.png)',
      '![js](javascript:alert(1))',
      '![proto-rel](//evil.com/a.png)',
      '![root-abs](/abs/a.png)',
      '![data](data:text/html,<script>alert(1)</script>)',
      '<img src="wiki-asset://local/asset?path=/vault/secret.png" alt="raw-proto" onerror="alert(1)">'
    ].join('\n\n')

    const { container: unsafeContainer } = render(
      renderMarkdownToReact(unsafeMarkdown, { documentPath: '/vault/docs/page.md' })
    )

    for (const img of unsafeContainer.querySelectorAll('img')) {
      expect(img.getAttribute('src')).toBeNull()
      expect(img.hasAttribute('onerror')).toBe(false)
    }
    expect(unsafeContainer.innerHTML).not.toContain('wiki-asset:')
    expect(unsafeContainer.innerHTML).not.toContain('javascript:')
  })

  it('preserves inline image alt text in Preview heading ID slugs to match /toc anchor links', () => {
    const markdown = [
      '- [Badge Architecture](#badge-architecture)',
      '',
      '# ![Badge](./assets/badge%20(1).png) Architecture'
    ].join('\n')

    const scrollIntoViewMock = vi.fn()
    const origScrollIntoView = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = scrollIntoViewMock

    try {
      const { container } = render(
        <MarkdownPreview
          content={markdown}
          scrollTop={0}
          theme="light"
          documentPath="/vault/docs/guide.md"
        />
      )

      const h1 = container.querySelector('h1')
      expect(h1).toHaveAttribute('id', 'badge-architecture')
      fireEvent.click(screen.getByRole('link', { name: 'Badge Architecture' }))
      expect(scrollIntoViewMock).toHaveBeenCalledTimes(1)
      expect(scrollIntoViewMock.mock.instances[0]).toBe(h1)
    } finally {
      Element.prototype.scrollIntoView = origScrollIntoView
    }
  })

  it('hides YAML frontmatter, offsets data-source-line/end-line by bodyStartLine - 1, isolates cache across offsets, and shows empty state when body is empty', () => {
    const bodyLines = [
      '# Title',
      '',
      '---',
      '',
      '| ColA | ColB |',
      '| --- | --- |',
      '| A | B |',
      '',
      '```ts',
      'const x = 1',
      '```'
    ]
    const body = bodyLines.join('\n')
    const frontmatterLines = ['---', '# comment', 'status: todo', 'priority: high', '---']
    const withFrontmatter = [...frontmatterLines, ...bodyLines].join('\n')

    const { container, rerender } = render(
      <MarkdownPreview content={withFrontmatter} scrollTop={0} theme="light" />
    )

    // YAML lines are hidden (only the mid-body thematic break <hr> at line 8 renders)
    expect(container.textContent).not.toContain('status: todo')
    expect(container.textContent).not.toContain('priority: high')
    const hrs = container.querySelectorAll('hr')
    expect(hrs).toHaveLength(1)
    expect(hrs[0]).toHaveAttribute('data-source-line', '8')
    expect(hrs[0]).toHaveAttribute('data-source-end-line', '8')

    // bodyStartLine = 6 -> offset = 5
    const h1 = container.querySelector('h1')
    expect(h1).toHaveAttribute('data-source-line', '6')
    expect(h1).toHaveAttribute('data-source-end-line', '6')

    const tableWrapper = container.querySelector('.md-table-wrapper')
    expect(tableWrapper).toHaveAttribute('data-source-line', '10')
    expect(tableWrapper).toHaveAttribute('data-source-end-line', '12')

    const codeBlock = container.querySelector('[data-testid="preview-code-block"]')
    expect(codeBlock).toHaveAttribute('data-source-line', '14')
    expect(codeBlock).toHaveAttribute('data-source-end-line', '16')

    // Identical body without frontmatter must NOT hit stale offset=5 cache
    rerender(<MarkdownPreview content={body} scrollTop={0} theme="light" />)
    expect(container.querySelector('h1')).toHaveAttribute('data-source-line', '1')
    expect(container.querySelector('hr')).toHaveAttribute('data-source-line', '3')
    expect(container.querySelector('.md-table-wrapper')).toHaveAttribute('data-source-line', '5')
    expect(container.querySelector('[data-testid="preview-code-block"]')).toHaveAttribute(
      'data-source-line',
      '9'
    )

    // Frontmatter-only document shows empty preview placeholder
    rerender(<MarkdownPreview content={'---\ntitle: Only\n---\n'} scrollTop={0} theme="light" />)
    expect(screen.getByText('미리 볼 내용이 없습니다.')).toBeInTheDocument()

    // Unclosed frontmatter & closed syntax-error frontmatter render safely without exceptions
    rerender(
      <MarkdownPreview content={'---\nbad: [unclosed\n---\n# Safe Heading'} scrollTop={0} theme="light" />
    )
    expect(container.textContent).not.toContain('bad:')
    expect(container.querySelector('h1')).toHaveAttribute('data-source-line', '4')

    rerender(<MarkdownPreview content={'---\ntitle: unclosed\n# Fallback'} scrollTop={0} theme="light" />)
    expect(screen.getByRole('heading', { level: 1, name: 'Fallback' })).toBeInTheDocument()
  })

  it('applies optional diff block classes, focus ring, and word highlights without affecting normal preview', () => {
    const md = ['# Title', '', 'Hello **old** world.', '', 'Added line.'].join('\n')

    const { container, rerender } = render(<MarkdownPreview content={md} scrollTop={0} theme="light" />)
    expect(container.querySelectorAll('.md-diff-block')).toHaveLength(0)
    expect(container.querySelectorAll('.md-diff-word-highlight')).toHaveLength(0)

    rerender(
      <MarkdownPreview
        content={md}
        scrollTop={0}
        theme="light"
        diffBlocks={[
          { startLine: 1, endLine: 1, status: 'unchanged', changeIndex: null, wordRanges: [] },
          {
            startLine: 3,
            endLine: 3,
            status: 'modified',
            changeIndex: 0,
            wordRanges: [{ from: 6, to: 9 }]
          },
          { startLine: 5, endLine: 5, status: 'added', changeIndex: 1, wordRanges: [] }
        ]}
        activeDiffChangeIndex={0}
      />
    )

    const h1 = container.querySelector('h1')
    expect(h1).not.toHaveClass('md-diff-block')

    const modifiedP = container.querySelector('p[data-source-line="3"]')
    expect(modifiedP).toHaveClass('md-diff-block', 'md-diff-block--modified', 'is-diff-focused')
    expect(modifiedP).toHaveAttribute('data-diff-change-index', '0')

    const wordMarks = modifiedP?.querySelectorAll('mark.md-diff-word-highlight')
    expect(wordMarks).toHaveLength(1)
    expect(wordMarks?.[0].textContent).toBe('old')

    const addedP = container.querySelector('p[data-source-line="5"]')
    expect(addedP).toHaveClass('md-diff-block', 'md-diff-block--added')
    expect(addedP).not.toHaveClass('is-diff-focused')
    expect(addedP).toHaveAttribute('data-diff-change-index', '1')
  })

  it('aligns word highlights in lists/images and forwards diff attributes onto Mermaid blocks', () => {
    const md = ['- Item old', '', 'Before ![pic](img.png) after', '', '```mermaid', 'graph TD', '  A --> B', '```'].join('\n')
    const { container } = render(
      <MarkdownPreview
        content={md}
        scrollTop={0}
        theme="light"
        diffBlocks={[
          {
            startLine: 1,
            endLine: 1,
            status: 'modified',
            changeIndex: 0,
            wordRanges: [{ from: 5, to: 8 }] // "old" in "Item old"
          },
          {
            startLine: 3,
            endLine: 3,
            status: 'modified',
            changeIndex: 1,
            wordRanges: [{ from: 8, to: 13 }] // "after" in "Before  after"
          },
          { startLine: 5, endLine: 8, status: 'modified', changeIndex: 2, wordRanges: [] }
        ]}
        activeDiffChangeIndex={2}
      />
    )

    const listMarks = container.querySelectorAll('ul[data-source-line="1"] mark.md-diff-word-highlight')
    expect(listMarks).toHaveLength(1)
    expect(listMarks[0].textContent).toBe('old')

    const imgMarks = container.querySelectorAll('p[data-source-line="3"] mark.md-diff-word-highlight')
    expect(imgMarks).toHaveLength(1)
    expect(imgMarks[0].textContent).toBe('after')

    const mermaidBlock = screen.getByTestId('mermaid-diagram')
    expect(mermaidBlock).toHaveClass('md-diff-block', 'md-diff-block--modified', 'is-diff-focused')
    expect(mermaidBlock).toHaveAttribute('data-diff-status', 'modified')
    expect(mermaidBlock).toHaveAttribute('data-diff-change-index', '2')
  })
})
