import { type RefObject, useCallback, useLayoutEffect, useMemo, useState } from 'react'
import type { EditorView } from '@codemirror/view'
import type { Editor } from '@tiptap/core'
import type { TextMatchSpan } from '@shared/search'
import {
  areDocumentFindCriteriaEqual,
  type DocumentFindCriteria,
  type DocumentFindHighlightQuery,
  type DocumentFindResultReport,
  findTextMatchesInDocument,
  inspectDomSingleLineSelection,
  readRawEditorSingleLineSelection
} from '../editor/documentFind'
import { findPreviewSearchMatches } from '../editor/markdownPreview'
import { PREVIEW_SEARCH_CHROME_SELECTOR } from '../editor/previewSearchHighlight'
import type { RawFindHighlightRequest } from '../editor/rawSearchHighlight'
import { readWysiwygSingleLineSelection } from '../editor/wysiwygSearchHighlight'
import type { EditorMode } from '../stores/PaneTabStore'
import {
  type PaneFindControl,
  type PaneFindMatchResultBase,
  usePaneFindSession
} from './usePaneFindSession'

type FindSearchSource = 'raw' | 'wysiwyg' | 'preview'

export interface DocumentFindDomRefs {
  rawEditorViewRef: RefObject<EditorView | null>
  wysiwygEditorRef: RefObject<Editor | null>
  previewContainerRef: RefObject<HTMLDivElement | null>
  splitPreviewContainerRef: RefObject<HTMLDivElement | null>
  editorBodyRef: RefObject<HTMLDivElement | null>
}

interface ModeHighlightOutputs {
  raw: RawFindHighlightRequest | null
  wysiwyg: DocumentFindHighlightQuery | null
  preview: DocumentFindHighlightQuery | null
}

interface ModeHighlightContext {
  rawMatches: readonly TextMatchSpan[]
  activeIndex: number
  scrollNonce: number
  criteria: DocumentFindCriteria
}

interface ModeFindStrategy {
  source: FindSearchSource
  focus: (dom: DocumentFindDomRefs) => void
  readSelection: (dom: DocumentFindDomRefs) => string | null
  buildHighlights: (ctx: ModeHighlightContext) => ModeHighlightOutputs
}

interface DocumentEditorMatchResult extends PaneFindMatchResultBase {
  rawMatches: readonly TextMatchSpan[]
}

const EMPTY_RAW_MATCHES: readonly TextMatchSpan[] = []

const EMPTY_HIGHLIGHT_OUTPUTS: ModeHighlightOutputs = {
  raw: null,
  wysiwyg: null,
  preview: null
}

function buildRichHighlightQuery(
  criteria: DocumentFindCriteria,
  activeIndex: number,
  scrollNonce: number
): DocumentFindHighlightQuery {
  return {
    isActive: true,
    criteria,
    activeIndex,
    scrollNonce
  }
}

function buildRawHighlightRequest(ctx: ModeHighlightContext): RawFindHighlightRequest {
  return {
    isActive: true,
    matches: ctx.rawMatches,
    activeIndex: ctx.activeIndex,
    scrollNonce: ctx.scrollNonce
  }
}

const MODE_FIND_STRATEGIES: Record<EditorMode, ModeFindStrategy> = {
  raw: {
    source: 'raw',
    focus: ({ rawEditorViewRef }) => rawEditorViewRef.current?.focus(),
    readSelection: ({ rawEditorViewRef }) =>
      readRawEditorSingleLineSelection(rawEditorViewRef.current),
    buildHighlights: (ctx) => ({
      raw: buildRawHighlightRequest(ctx),
      wysiwyg: null,
      preview: null
    })
  },
  split: {
    source: 'raw',
    focus: ({ rawEditorViewRef }) => rawEditorViewRef.current?.focus(),
    readSelection: ({ rawEditorViewRef, splitPreviewContainerRef }) => {
      const previewSelection = inspectDomSingleLineSelection(
        splitPreviewContainerRef.current,
        PREVIEW_SEARCH_CHROME_SELECTOR
      )
      if (previewSelection.inBoundary) {
        return previewSelection.value
      }
      return readRawEditorSingleLineSelection(rawEditorViewRef.current)
    },
    buildHighlights: (ctx) => ({
      raw: buildRawHighlightRequest(ctx),
      wysiwyg: null,
      preview: buildRichHighlightQuery(ctx.criteria, -1, 0)
    })
  },
  wysiwyg: {
    source: 'wysiwyg',
    focus: ({ wysiwygEditorRef, editorBodyRef }) => {
      const editor = wysiwygEditorRef.current
      if (editor && !editor.isDestroyed) {
        editor.view.focus()
        return
      }
      editorBodyRef.current?.querySelector<HTMLElement>('[data-testid="document-editor"]')?.focus()
    },
    readSelection: ({ wysiwygEditorRef }) =>
      readWysiwygSingleLineSelection(wysiwygEditorRef.current),
    buildHighlights: (ctx) => ({
      raw: null,
      wysiwyg: buildRichHighlightQuery(ctx.criteria, ctx.activeIndex, ctx.scrollNonce),
      preview: null
    })
  },
  preview: {
    source: 'preview',
    focus: ({ previewContainerRef }) => previewContainerRef.current?.focus(),
    readSelection: ({ previewContainerRef }) =>
      inspectDomSingleLineSelection(previewContainerRef.current, PREVIEW_SEARCH_CHROME_SELECTOR)
        .value,
    buildHighlights: (ctx) => ({
      raw: null,
      wysiwyg: null,
      preview: buildRichHighlightQuery(ctx.criteria, ctx.activeIndex, ctx.scrollNonce)
    })
  }
}

export interface UseDocumentEditorFindOptions {
  content: string
  effectiveMode: EditorMode
  isImage: boolean
  findControl?: PaneFindControl
  domRefs: DocumentFindDomRefs
}

/**
 * Thin 4-mode Find Bar adapter (`raw`, `split`, `wysiwyg`, `preview`) for `DocumentEditor`,
 * delegating session state, match cursor tracking, and shortcuts to `usePaneFindSession`.
 */
export function useDocumentEditorFind({
  content,
  effectiveMode,
  isImage,
  findControl,
  domRefs
}: UseDocumentEditorFindOptions) {
  const modeStrategy = MODE_FIND_STRATEGIES[effectiveMode]
  const [wysiwygFindReport, setWysiwygFindReport] = useState<DocumentFindResultReport | null>(null)

  useLayoutEffect(() => {
    if (modeStrategy.source !== 'wysiwyg' && wysiwygFindReport !== null) {
      setWysiwygFindReport(null)
    }
  }, [modeStrategy.source, wysiwygFindReport])

  const focusActiveEditorBody = useCallback((): void => {
    modeStrategy.focus(domRefs)
  }, [domRefs, modeStrategy])

  const readSingleLineSelection = useCallback((): string | null => {
    if (isImage) return null
    return modeStrategy.readSelection(domRefs)
  }, [domRefs, isImage, modeStrategy])

  const resolveMatches = useCallback(
    (criteria: DocumentFindCriteria, isFindActive: boolean): DocumentEditorMatchResult => {
      if (!isFindActive) {
        return {
          matchCount: 0,
          errorMessage: null,
          rawMatches: EMPTY_RAW_MATCHES,
          isPending: false
        }
      }
      if (modeStrategy.source === 'raw') {
        const rawResult = findTextMatchesInDocument(content, criteria.query, criteria.options)
        return {
          matchCount: rawResult.matches.length,
          errorMessage: rawResult.errorMessage,
          rawMatches: rawResult.matches,
          isPending: false
        }
      }
      if (modeStrategy.source === 'preview') {
        const previewResult = findPreviewSearchMatches(content, criteria)
        return {
          matchCount: previewResult.matchCount,
          errorMessage: previewResult.errorMessage,
          rawMatches: EMPTY_RAW_MATCHES,
          isPending: false
        }
      }
      const resolvedWysiwygReport =
        wysiwygFindReport !== null &&
        areDocumentFindCriteriaEqual(wysiwygFindReport.criteria, criteria)
          ? wysiwygFindReport
          : null
      return resolvedWysiwygReport
        ? {
            matchCount: resolvedWysiwygReport.matchCount,
            errorMessage: resolvedWysiwygReport.errorMessage,
            rawMatches: EMPTY_RAW_MATCHES,
            isPending: false
          }
        : {
            matchCount: 0,
            errorMessage: null,
            rawMatches: EMPTY_RAW_MATCHES,
            isPending: true
          }
    },
    [content, modeStrategy.source, wysiwygFindReport]
  )

  const session = usePaneFindSession({
    findControl,
    isDisabled: isImage,
    readSelection: readSingleLineSelection,
    resolveMatches,
    onCloseFocus: focusActiveEditorBody
  })

  const findHighlights = useMemo<ModeHighlightOutputs>(
    () =>
      session.isFindActive
        ? modeStrategy.buildHighlights({
            rawMatches: session.matchResult.rawMatches ?? EMPTY_RAW_MATCHES,
            activeIndex: session.activeMatchIndex,
            scrollNonce: session.scrollNonce,
            criteria: session.criteria
          })
        : EMPTY_HIGHLIGHT_OUTPUTS,
    [
      modeStrategy,
      session.activeMatchIndex,
      session.criteria,
      session.isFindActive,
      session.matchResult.rawMatches,
      session.scrollNonce
    ]
  )

  return {
    isFindActive: session.isFindActive,
    rawFindHighlight: findHighlights.raw,
    wysiwygFindHighlight: findHighlights.wysiwyg,
    previewFindHighlight: findHighlights.preview,
    handleWysiwygFindResultChange: setWysiwygFindReport,
    findBarProps: session.findBarProps,
    handleHeaderToggle: session.handleToggle,
    handleEditorFindKeyDown: session.handleKeyDown
  }
}
