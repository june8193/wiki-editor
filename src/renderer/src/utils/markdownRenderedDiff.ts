import { extractFrontmatterBody, parseFrontmatterDocument } from '@shared/frontmatter'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import {
  computeIntraLineHighlights,
  type DiffTextRange,
  parseUnifiedDiff
} from './unifiedDiff'

export type FrontmatterDiffStatus = 'added' | 'removed' | 'modified'

export interface FrontmatterDiffEntry {
  key: string
  status: FrontmatterDiffStatus
  oldValue: string | null
  newValue: string | null
}

export type MarkdownDiffBlockStatus = 'unchanged' | 'modified' | 'removed' | 'added'

export interface MarkdownDiffBlockAnnotation {
  startLine: number
  endLine: number
  status: MarkdownDiffBlockStatus
  changeIndex: number | null
  wordRanges: DiffTextRange[]
}

export interface MarkdownRenderedDiffAnalysis {
  frontmatterChanges: FrontmatterDiffEntry[]
  oldBlocks: MarkdownDiffBlockAnnotation[]
  newBlocks: MarkdownDiffBlockAnnotation[]
  totalChanges: number
}

export interface MarkdownRenderedDiffInput {
  oldContent: string | null
  newContent: string | null
  rawPatch?: string
}

interface MdastNodeLike {
  type: string
  value?: string
  position?: {
    start?: { line?: number }
    end?: { line?: number }
  }
  children?: MdastNodeLike[]
}

interface ExtractedBlock {
  annotation: MarkdownDiffBlockAnnotation
  plainText: string
}

interface LineChangeRun {
  oldLines: Set<number>
  newLines: Set<number>
}

const MAX_BLOCK_WORD_DIFF_LENGTH = 4000
const MAX_BLOCK_WORD_DIFF_TOKENS = 500
const gfmParser = unified().use(remarkParse).use(remarkGfm)

function normalizeFrontmatterEntries(content: string | null): {
  hasSyntaxError: boolean
  entries: Map<string, string>
} {
  if (content === null) {
    return { hasSyntaxError: false, entries: new Map() }
  }
  const parsed = parseFrontmatterDocument(content)
  if (parsed.issues.some((issue) => issue.code === 'yaml-syntax-error')) {
    return { hasSyntaxError: true, entries: new Map() }
  }
  const entries = new Map<string, string>()
  for (const entry of parsed.unknownEntries) {
    entries.set(entry.key, entry.rawValue.trim())
  }
  return { hasSyntaxError: false, entries }
}

/**
 * Computes added, removed, and modified YAML frontmatter properties between two markdown documents.
 * Falls back to an empty list when either document contains invalid YAML syntax.
 */
export function extractFrontmatterDiff(
  oldContent: string | null,
  newContent: string | null
): FrontmatterDiffEntry[] {
  const oldParsed = normalizeFrontmatterEntries(oldContent)
  const newParsed = normalizeFrontmatterEntries(newContent)
  if (oldParsed.hasSyntaxError || newParsed.hasSyntaxError) {
    return []
  }

  const changes: FrontmatterDiffEntry[] = []

  for (const [key, oldValue] of oldParsed.entries) {
    if (!newParsed.entries.has(key)) {
      changes.push({ key, status: 'removed', oldValue, newValue: null })
    } else {
      const newValue = newParsed.entries.get(key)!
      if (oldValue !== newValue) {
        changes.push({ key, status: 'modified', oldValue, newValue })
      }
    }
  }

  for (const [key, newValue] of newParsed.entries) {
    if (!oldParsed.entries.has(key)) {
      changes.push({ key, status: 'added', oldValue: null, newValue })
    }
  }

  return changes
}

function extractMdastPlainText(node: MdastNodeLike): string {
  if (node.type === 'text' || node.type === 'inlineCode' || node.type === 'code') {
    return node.value ?? ''
  }
  if (node.type === 'image' || node.type === 'break') {
    return ''
  }
  if (Array.isArray(node.children)) {
    return node.children.map(extractMdastPlainText).join('')
  }
  return ''
}

function extractTopLevelBlocks(content: string | null): ExtractedBlock[] {
  if (content === null) {
    return []
  }
  const slice = extractFrontmatterBody(content)
  const body = slice.body.replace(/\r\n?/g, '\n')
  if (body.trim().length === 0) {
    return []
  }
  const lineOffset = slice.bodyStartLine - 1
  const root = gfmParser.parse(body) as unknown as MdastNodeLike
  const blocks: ExtractedBlock[] = []
  for (const child of root.children ?? []) {
    const rawStart = child.position?.start?.line
    const rawEnd = child.position?.end?.line
    if (typeof rawStart !== 'number' || typeof rawEnd !== 'number') {
      continue
    }
    blocks.push({
      annotation: {
        startLine: rawStart + lineOffset,
        endLine: rawEnd + lineOffset,
        status: 'unchanged',
        changeIndex: null,
        wordRanges: []
      },
      plainText: extractMdastPlainText(child)
    })
  }
  return blocks
}

function createLineChangeRunAccumulator() {
  const runs: LineChangeRun[] = []
  let activeRun: LineChangeRun | null = null

  const ensureRun = (): LineChangeRun => {
    if (!activeRun) {
      activeRun = { oldLines: new Set(), newLines: new Set() }
    }
    return activeRun
  }

  return {
    addOld(lineNumber: number): void {
      ensureRun().oldLines.add(lineNumber)
    },
    addNew(lineNumber: number): void {
      ensureRun().newLines.add(lineNumber)
    },
    flush(): void {
      if (activeRun && (activeRun.oldLines.size > 0 || activeRun.newLines.size > 0)) {
        runs.push(activeRun)
      }
      activeRun = null
    },
    getRuns(): LineChangeRun[] {
      this.flush()
      return runs
    }
  }
}

function extractChangeRunsFromPatch(rawPatch: string): LineChangeRun[] {
  const parsed = parseUnifiedDiff(rawPatch)
  const acc = createLineChangeRunAccumulator()

  for (const hunk of parsed.hunks) {
    for (const line of hunk.lines) {
      if (line.type === 'delete' && line.oldLineNumber !== null) {
        acc.addOld(line.oldLineNumber)
      } else if (line.type === 'add' && line.newLineNumber !== null) {
        acc.addNew(line.newLineNumber)
      } else if (line.type === 'context') {
        acc.flush()
      }
    }
    acc.flush()
  }

  return acc.getRuns()
}

function computeFallbackLineChangeRuns(oldContent: string, newContent: string): LineChangeRun[] {
  const oldLines = oldContent.replace(/\r\n?/g, '\n').split('\n')
  const newLines = newContent.replace(/\r\n?/g, '\n').split('\n')
  const n = oldLines.length
  const m = newLines.length
  const cols = m + 1
  const dp = new Uint32Array((n + 1) * cols)

  for (let i = n - 1; i >= 0; i -= 1) {
    const row = i * cols
    const nextRow = (i + 1) * cols
    for (let j = m - 1; j >= 0; j -= 1) {
      if (oldLines[i] === newLines[j]) {
        dp[row + j] = dp[nextRow + j + 1] + 1
      } else {
        const down = dp[nextRow + j]
        const right = dp[row + j + 1]
        dp[row + j] = down >= right ? down : right
      }
    }
  }

  const acc = createLineChangeRunAccumulator()
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (oldLines[i] === newLines[j]) {
      acc.flush()
      i += 1
      j += 1
    } else if (dp[(i + 1) * cols + j] >= dp[i * cols + j + 1]) {
      acc.addOld(i + 1)
      i += 1
    } else {
      acc.addNew(j + 1)
      j += 1
    }
  }
  while (i < n) {
    acc.addOld(i + 1)
    i += 1
  }
  while (j < m) {
    acc.addNew(j + 1)
    j += 1
  }
  return acc.getRuns()
}

function blockIntersectsLines(block: MarkdownDiffBlockAnnotation, lines: Set<number>): boolean {
  for (const line of lines) {
    if (line >= block.startLine && line <= block.endLine) {
      return true
    }
  }
  return false
}

/**
 * Analyzes frontmatter and GFM block-level differences between two markdown document revisions.
 */
export function analyzeMarkdownRenderedDiff({
  oldContent,
  newContent,
  rawPatch
}: MarkdownRenderedDiffInput): MarkdownRenderedDiffAnalysis {
  const frontmatterChanges = extractFrontmatterDiff(oldContent, newContent)
  const oldExtracted = extractTopLevelBlocks(oldContent)
  const newExtracted = extractTopLevelBlocks(newContent)

  let nextChangeIndex = 0

  if (oldContent === null) {
    for (const block of newExtracted) {
      block.annotation.status = 'added'
      block.annotation.changeIndex = nextChangeIndex++
    }
    return {
      frontmatterChanges,
      oldBlocks: [],
      newBlocks: newExtracted.map((b) => b.annotation),
      totalChanges: nextChangeIndex
    }
  }

  if (newContent === null) {
    for (const block of oldExtracted) {
      block.annotation.status = 'removed'
      block.annotation.changeIndex = nextChangeIndex++
    }
    return {
      frontmatterChanges,
      oldBlocks: oldExtracted.map((b) => b.annotation),
      newBlocks: [],
      totalChanges: nextChangeIndex
    }
  }

  const patchRuns = rawPatch ? extractChangeRunsFromPatch(rawPatch) : []
  const changeRuns =
    patchRuns.length > 0
      ? patchRuns
      : oldContent !== newContent
        ? computeFallbackLineChangeRuns(oldContent, newContent)
        : []

  for (const run of changeRuns) {
    const matchedOld = oldExtracted.filter(
      (b) => b.annotation.changeIndex === null && blockIntersectsLines(b.annotation, run.oldLines)
    )
    const matchedNew = newExtracted.filter(
      (b) => b.annotation.changeIndex === null && blockIntersectsLines(b.annotation, run.newLines)
    )

    const pairCount = Math.min(matchedOld.length, matchedNew.length)
    for (let i = 0; i < pairCount; i += 1) {
      const oldBlock = matchedOld[i]
      const newBlock = matchedNew[i]
      const changeIndex = nextChangeIndex++
      const { oldRanges, newRanges } = computeIntraLineHighlights(
        oldBlock.plainText,
        newBlock.plainText,
        MAX_BLOCK_WORD_DIFF_LENGTH,
        MAX_BLOCK_WORD_DIFF_TOKENS
      )
      oldBlock.annotation.status = 'modified'
      oldBlock.annotation.changeIndex = changeIndex
      oldBlock.annotation.wordRanges = oldRanges

      newBlock.annotation.status = 'modified'
      newBlock.annotation.changeIndex = changeIndex
      newBlock.annotation.wordRanges = newRanges
    }

    for (let i = pairCount; i < matchedOld.length; i += 1) {
      matchedOld[i].annotation.status = 'removed'
      matchedOld[i].annotation.changeIndex = nextChangeIndex++
    }

    for (let i = pairCount; i < matchedNew.length; i += 1) {
      matchedNew[i].annotation.status = 'added'
      matchedNew[i].annotation.changeIndex = nextChangeIndex++
    }
  }

  return {
    frontmatterChanges,
    oldBlocks: oldExtracted.map((b) => b.annotation),
    newBlocks: newExtracted.map((b) => b.annotation),
    totalChanges: nextChangeIndex
  }
}
