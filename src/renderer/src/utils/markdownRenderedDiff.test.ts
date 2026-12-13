import { describe, expect, it } from 'vitest'
import { analyzeMarkdownRenderedDiff } from './markdownRenderedDiff'

describe('markdownRenderedDiff', () => {
  describe('frontmatter diff', () => {
    it('extracts added, removed, and modified frontmatter properties while ignoring unchanged ones', () => {
      const oldContent = [
        '---',
        'title: Old Title',
        'status: draft',
        'deprecated: true',
        'tags:',
        '  - alpha',
        '---',
        '',
        '# Body'
      ].join('\n')

      const newContent = [
        '---',
        'title: New Title',
        'status: draft',
        'author: Alice',
        'tags:',
        '  - alpha',
        '---',
        '',
        '# Body'
      ].join('\n')

      const result = analyzeMarkdownRenderedDiff({ oldContent, newContent })

      expect(result.frontmatterChanges).toEqual([
        { key: 'title', status: 'modified', oldValue: 'Old Title', newValue: 'New Title' },
        { key: 'deprecated', status: 'removed', oldValue: 'true', newValue: null },
        { key: 'author', status: 'added', oldValue: null, newValue: 'Alice' }
      ])
    })

    it('falls back safely without throwing when YAML frontmatter has syntax errors', () => {
      const oldContent = ['---', 'title: [unclosed', '---', '', '# Old'].join('\n')
      const newContent = ['---', 'title: Valid', '---', '', '# New'].join('\n')

      const result = analyzeMarkdownRenderedDiff({ oldContent, newContent })

      expect(result.frontmatterChanges).toEqual([])
      expect(result.oldBlocks.length).toBeGreaterThan(0)
      expect(result.newBlocks.length).toBeGreaterThan(0)
    })
  })

  describe('block classification, changeIndex, and word diff', () => {
    it('classifies unchanged, modified, removed, and added blocks with bodyStartLine offset and word ranges', () => {
      const oldContent = [
        '---',
        'title: Doc',
        '---',
        '',
        '# Heading',
        '',
        'First **old** paragraph.',
        '',
        'Removed paragraph.'
      ].join('\n')

      const newContent = [
        '---',
        'title: Doc',
        '---',
        '',
        '# Heading',
        '',
        'First **new** paragraph.',
        '',
        'Added paragraph.'
      ].join('\n')

      const rawPatch = [
        'diff --git a/doc.md b/doc.md',
        '--- a/doc.md',
        '+++ b/doc.md',
        '@@ -5,5 +5,5 @@',
        ' # Heading',
        ' ',
        '-First **old** paragraph.',
        '+First **new** paragraph.',
        ' ',
        '-Removed paragraph.',
        '+Added paragraph.'
      ].join('\n')

      const result = analyzeMarkdownRenderedDiff({ oldContent, newContent, rawPatch })

      expect(result.totalChanges).toBe(2)

      // Old blocks: Heading (line 5, unchanged), First old paragraph (line 7, modified idx 0), Removed paragraph (line 9, modified idx 1)
      expect(result.oldBlocks[0]).toMatchObject({
        startLine: 5,
        endLine: 5,
        status: 'unchanged',
        changeIndex: null,
        wordRanges: []
      })
      expect(result.oldBlocks[1]).toMatchObject({
        startLine: 7,
        endLine: 7,
        status: 'modified',
        changeIndex: 0
      })
      // "First old paragraph." -> "old" is at [6, 9]
      expect(result.oldBlocks[1].wordRanges).toEqual([{ from: 6, to: 9 }])

      expect(result.newBlocks[1]).toMatchObject({
        startLine: 7,
        endLine: 7,
        status: 'modified',
        changeIndex: 0
      })
      // "First new paragraph." -> "new" is at [6, 9]
      expect(result.newBlocks[1].wordRanges).toEqual([{ from: 6, to: 9 }])
    })

    it('classifies pure added and pure removed blocks accurately when rawPatch has separate hunks', () => {
      const oldContent = [
        '# Intro',
        '',
        'To be deleted.',
        '',
        'Middle.',
        '',
        'End.'
      ].join('\n')

      const newContent = [
        '# Intro',
        '',
        'Middle.',
        '',
        'Newly inserted.',
        '',
        'End.'
      ].join('\n')

      const rawPatch = [
        'diff --git a/doc.md b/doc.md',
        '--- a/doc.md',
        '+++ b/doc.md',
        '@@ -1,7 +1,7 @@',
        ' # Intro',
        ' ',
        '-To be deleted.',
        '-',
        ' Middle.',
        ' ',
        '+Newly inserted.',
        '+',
        ' End.'
      ].join('\n')

      const result = analyzeMarkdownRenderedDiff({ oldContent, newContent, rawPatch })

      expect(result.totalChanges).toBe(2)
      expect(result.oldBlocks.map((b) => [b.status, b.changeIndex])).toEqual([
        ['unchanged', null],
        ['removed', 0],
        ['unchanged', null],
        ['unchanged', null]
      ])
      expect(result.newBlocks.map((b) => [b.status, b.changeIndex])).toEqual([
        ['unchanged', null],
        ['unchanged', null],
        ['added', 1],
        ['unchanged', null]
      ])
    })

    it('marks all blocks as added for new files and all blocks as removed for deleted files', () => {
      const added = analyzeMarkdownRenderedDiff({
        oldContent: null,
        newContent: '# New\n\nParagraph'
      })
      expect(added.totalChanges).toBe(2)
      expect(added.oldBlocks).toEqual([])
      expect(added.newBlocks.map((b) => [b.status, b.changeIndex])).toEqual([
        ['added', 0],
        ['added', 1]
      ])

      const removed = analyzeMarkdownRenderedDiff({
        oldContent: '# Old\n\nParagraph',
        newContent: null
      })
      expect(removed.totalChanges).toBe(2)
      expect(removed.newBlocks).toEqual([])
      expect(removed.oldBlocks.map((b) => [b.status, b.changeIndex])).toEqual([
        ['removed', 0],
        ['removed', 1]
      ])
    })
  })
})
