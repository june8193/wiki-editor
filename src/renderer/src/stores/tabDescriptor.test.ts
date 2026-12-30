import { describe, expect, it } from 'vitest'
import type { DocumentBuffer } from '@shared/documentBuffer'
import type { DiffTabItem, DocumentTabItem, SnapshotTabItem } from './PaneTabStore'
import {
  describeTab,
  getTabIdentityKey,
  isPreviewTab,
  pinTabItem,
  resolveActiveTabContext,
  resolveSidebarContextModes,
  toTabTransferPayload
} from './tabDescriptor'

function makeDocumentBuffer(overrides: Partial<DocumentBuffer> = {}): DocumentBuffer {
  return {
    version: 1,
    key: 'c:/wiki/notes/guide.md',
    path: 'C:/wiki/notes/guide.md',
    name: 'guide.md',
    kind: 'workspace',
    contentKind: 'text',
    content: '# Guide\n\nHello',
    savedContent: '# Guide\n\nHello',
    encoding: 'utf-8',
    savedEncoding: 'utf-8',
    isDirty: false,
    isSaving: false,
    ...overrides
  }
}

function makeDocumentTab(overrides: Partial<DocumentTabItem> = {}): DocumentTabItem {
  return {
    id: 'tab-doc-1',
    kind: 'document',
    bufferKey: 'c:/wiki/notes/guide.md',
    mode: 'wysiwyg',
    cursor: { selectionStart: 0, selectionEnd: 0 },
    scrollTop: 0,
    splitPreviewRatio: 0.5,
    ...overrides
  }
}

function makeDiffTab(overrides: Partial<DiffTabItem['diff']> = {}): DiffTabItem {
  return {
    id: 'tab-diff-1',
    kind: 'diff',
    diff: {
      request: {
        kind: 'commit',
        commitHash: 'abcdef1234567890',
        shortHash: 'abcdef1',
        path: 'src/utils/parser.ts',
        status: 'M'
      },
      viewMode: 'side-by-side',
      workspaceRootPath: 'C:/wiki',
      isPreview: true,
      ...overrides
    }
  }
}

function makeSnapshotTab(overrides: Partial<SnapshotTabItem['snapshot']> = {}): SnapshotTabItem {
  return {
    id: 'tab-snap-1',
    kind: 'snapshot',
    snapshot: {
      request: {
        path: 'src/app.ts',
        scope: {
          kind: 'git-ref',
          ref: 'abcdef1234567890',
          displayRef: 'abcdef1'
        }
      },
      scrollTop: 40,
      workspaceRootPath: 'C:/wiki',
      isPreview: true,
      ...overrides
    }
  }
}

describe('tabDescriptor', () => {
  it('describes markdown, code, image, and missing-buffer document tabs', () => {
    const mdBuffer = makeDocumentBuffer({ isDirty: true })
    const mdTab = makeDocumentTab()
    const mdDesc = describeTab(mdTab, { buffers: { [mdBuffer.key]: mdBuffer } })

    expect(mdDesc.kind).toBe('document')
    expect(mdDesc.identityKey).toBe(mdBuffer.key)
    expect(mdDesc.isRenderable).toBe(true)
    expect(mdDesc.label).toBe('guide.md')
    expect(mdDesc.tooltip).toBe('C:/wiki/notes/guide.md')
    expect(mdDesc.badge).toBeNull()
    expect(mdDesc.isPreview).toBe(false)
    expect(mdDesc.canPin).toBe(false)
    expect(mdDesc.isDirty).toBe(true)
    expect(mdDesc.windowTitleContribution).toBe('guide.md')
    expect(mdDesc.supportsFindBar).toBe(true)
    expect(mdDesc.rightSidebar.outlineMode).toBe('headings')
    expect(mdDesc.rightSidebar.bottomSectionMode).toBe('properties')
    expect(mdDesc.rightSidebar.document).toEqual({
      documentName: 'guide.md',
      documentKey: mdBuffer.key,
      content: '# Guide\n\nHello',
      isMarkdownDocument: true
    })
    expect(pinTabItem(mdTab)).toBe(mdTab)
    expect(toTabTransferPayload(mdTab)).toEqual({
      bufferKey: mdBuffer.key,
      mode: 'wysiwyg',
      cursor: { selectionStart: 0, selectionEnd: 0 },
      scrollTop: 0,
      splitPreviewRatio: 0.5
    })

    const codeBuffer = makeDocumentBuffer({
      key: 'c:/wiki/src/index.ts',
      path: 'C:/wiki/src/index.ts',
      name: 'index.ts',
      content: 'export const x = 1'
    })
    const codeDesc = describeTab(makeDocumentTab({ bufferKey: codeBuffer.key }), {
      buffers: { [codeBuffer.key]: codeBuffer }
    })
    expect(codeDesc.rightSidebar.outlineMode).toBe('symbols')
    expect(codeDesc.rightSidebar.bottomSectionMode).toBe('references')
    expect(codeDesc.supportsFindBar).toBe(true)

    const imageBuffer = makeDocumentBuffer({
      key: 'c:/wiki/assets/logo.png',
      path: 'C:/wiki/assets/logo.png',
      name: 'logo.png',
      contentKind: 'image',
      content: ''
    })
    const imageDesc = describeTab(makeDocumentTab({ bufferKey: imageBuffer.key }), {
      buffers: { [imageBuffer.key]: imageBuffer }
    })
    expect(imageDesc.supportsFindBar).toBe(false)
    expect(imageDesc.rightSidebar.outlineMode).toBe('headings')
    expect(imageDesc.rightSidebar.bottomSectionMode).toBe('properties')

    const missingDesc = describeTab(mdTab, { buffers: {} })
    expect(missingDesc.isRenderable).toBe(false)
    expect(missingDesc.supportsFindBar).toBe(false)
    expect(missingDesc.windowTitleContribution).toBeNull()
  })

  it('describes diff tabs with badge, preview/pin, right sidebar symbol context, and transfer payload', () => {
    const diffTab = makeDiffTab()
    const desc = describeTab(diffTab, {
      diffTabsByKey: {
        [getTabIdentityKey(diffTab)]: {
          patch: {
            status: 'loaded',
            diff: {
              path: 'src/utils/parser.ts',
              status: 'M',
              isBinary: false,
              isTruncated: false,
              existsInWorkspace: true,
              rawPatch: '@@ -1 +1 @@\n-const a = 1\n+const a = 2\n'
            }
          }
        }
      }
    })

    expect(desc.kind).toBe('diff')
    expect(desc.isRenderable).toBe(true)
    expect(desc.label).toBe('parser.ts (abcdef1)')
    expect(desc.tooltip).toBe('src/utils/parser.ts · Commit abcdef1')
    expect(desc.badge).toEqual({
      kind: 'diff',
      text: 'Diff',
      className: 'tab-diff-badge'
    })
    expect(desc.tabClassName).toContain('is-diff-tab')
    expect(desc.tabClassName).toContain('is-preview')
    expect(desc.isPreview).toBe(true)
    expect(desc.canPin).toBe(true)
    expect(desc.isDirty).toBe(false)
    expect(desc.windowTitleContribution).toBe('parser.ts (abcdef1)')
    expect(desc.supportsFindBar).toBe(true)
    expect(desc.rightSidebar.outlineMode).toBe('symbols')
    expect(desc.rightSidebar.bottomSectionMode).toBe('references')
    expect(desc.rightSidebar.document).toEqual({
      documentName: 'parser.ts',
      documentKey: getTabIdentityKey(diffTab),
      content: '',
      isMarkdownDocument: false,
      diffContext: {
        rawPatch: '@@ -1 +1 @@\n-const a = 1\n+const a = 2\n',
        filePath: 'src/utils/parser.ts',
        status: 'M'
      }
    })
    expect(isPreviewTab(diffTab)).toBe(true)
    expect(toTabTransferPayload(diffTab)).toEqual({
      kind: 'diff',
      diff: {
        request: diffTab.diff.request,
        viewMode: 'side-by-side',
        workspaceRootPath: 'C:/wiki'
      }
    })
    const pinned = pinTabItem(diffTab)
    expect(isPreviewTab(pinned)).toBe(false)
    expect(describeTab(pinned).canPin).toBe(false)
    expect(describeTab(pinned).tabClassName).not.toContain('is-preview')
  })

  it('describes snapshot tabs with lock badge, window title, right sidebar mode, and pin', () => {
    const snapTab = makeSnapshotTab()
    const snapKey = getTabIdentityKey(snapTab)
    const desc = describeTab(snapTab, {
      snapshotsByKey: {
        [snapKey]: {
          status: 'loaded',
          snapshot: {
            path: 'src/app.ts',
            scope: snapTab.snapshot.request.scope,
            content: 'export function main() {}',
            isBinary: false,
            isTruncated: false,
            existsInWorkspace: true,
            encoding: 'utf-8'
          }
        }
      }
    })

    expect(desc.kind).toBe('snapshot')
    expect(desc.isRenderable).toBe(true)
    expect(desc.label).toBe('app.ts')
    expect(desc.tooltip).toBe('src/app.ts · 🔒 abcdef1')
    expect(desc.badge).toEqual({
      kind: 'snapshot',
      text: '🔒 abcdef1',
      className: 'tab-snapshot-badge'
    })
    expect(desc.tabClassName).toContain('is-snapshot-tab')
    expect(desc.tabClassName).toContain('is-preview')
    expect(desc.isPreview).toBe(true)
    expect(desc.canPin).toBe(true)
    expect(desc.isDirty).toBe(false)
    expect(desc.windowTitleContribution).toBe('🔒 abcdef1 · app.ts')
    expect(desc.supportsFindBar).toBe(true)
    expect(desc.rightSidebar.outlineMode).toBe('symbols')
    expect(desc.rightSidebar.bottomSectionMode).toBe('references')
    expect(desc.rightSidebar.document).toEqual({
      documentName: 'app.ts',
      documentKey: snapKey,
      content: 'export function main() {}',
      isMarkdownDocument: false
    })
    expect(toTabTransferPayload(snapTab)).toEqual({
      kind: 'snapshot',
      snapshot: {
        request: snapTab.snapshot.request,
        scrollTop: 40,
        workspaceRootPath: 'C:/wiki'
      }
    })

    // Markdown snapshot stays non-markdown for properties/references (no frontmatter editing in snapshot),
    // and non-code extensions fall back to headings/properties
    const mdSnapTab = makeSnapshotTab({
      request: {
        path: 'docs/readme.md',
        scope: { kind: 'git-index', displayRef: 'Staged' }
      }
    })
    const mdSnapDesc = describeTab(mdSnapTab)
    expect(mdSnapDesc.rightSidebar.outlineMode).toBe('headings')
    expect(mdSnapDesc.rightSidebar.bottomSectionMode).toBe('properties')

    const pinned = pinTabItem(snapTab)
    expect(isPreviewTab(pinned)).toBe(false)
    expect(describeTab(pinned).canPin).toBe(false)
  })

  it('resolves empty active tab context safely and shares sidebar mode classification', () => {
    const empty = resolveActiveTabContext(null)
    expect(empty.descriptor).toBeNull()
    expect(empty.windowTitleContribution).toBeNull()
    expect(empty.supportsFindBar).toBe(false)
    expect(empty.rightSidebar.outlineMode).toBe('headings')
    expect(empty.rightSidebar.bottomSectionMode).toBe('properties')
    expect(empty.rightSidebar.document).toEqual({
      documentName: null,
      documentKey: null,
      content: '',
      isMarkdownDocument: false
    })

    expect(
      resolveSidebarContextModes({
        documentName: 'helper.ts',
        documentKey: 'k1',
        content: '',
        isMarkdownDocument: false
      })
    ).toEqual({
      symbolTargetFile: 'helper.ts',
      outlineMode: 'symbols',
      bottomSectionMode: 'references'
    })
  })

  it('exposes workspaceRootPath and documentBufferKey uniformly across tab kinds', () => {
    const docTab = makeDocumentTab({ bufferKey: 'C:/wiki/note.md' })
    const docBuffer = makeDocumentBuffer({ key: 'C:/wiki/note.md', name: 'note.md' })
    const diffTab = makeDiffTab({ workspaceRootPath: 'C:/wiki' })
    const snapTab = makeSnapshotTab({ workspaceRootPath: 'C:/wiki' })

    expect(describeTab(docTab, { buffers: { 'C:/wiki/note.md': docBuffer } })).toMatchObject({
      workspaceRootPath: null,
      documentBufferKey: 'C:/wiki/note.md'
    })
    expect(describeTab(docTab)).toMatchObject({
      workspaceRootPath: null,
      documentBufferKey: null
    })
    expect(describeTab(diffTab)).toMatchObject({
      workspaceRootPath: 'C:/wiki',
      documentBufferKey: null
    })
    expect(describeTab(snapTab)).toMatchObject({
      workspaceRootPath: 'C:/wiki',
      documentBufferKey: null
    })
  })
})
