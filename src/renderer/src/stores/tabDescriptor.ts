import type { DocumentBuffer } from '@shared/documentBuffer'
import type { GitBlobSnapshotRequest } from '@shared/symbol'
import {
  cloneTabTransferDiffState,
  cloneTabTransferSnapshotState,
  extractTabViewState,
  type TabTransferPayload
} from '@shared/window'
import type { SnapshotContentState } from '../components/SnapshotViewer'
import type { ResolvedDiffTabState } from './VirtualTabRuntime'
import { isSymbolSupportedFile } from '../editor/codeSymbolExtractor'
import {
  isImageDocument,
  isMarkdownDocument,
  type SidebarDocumentContext
} from '../editor/editorModes'
import {
  formatGitDiffTabKey,
  formatGitFileLabel,
  getGitDiffContextLabel,
  getGitDiffTabLabel,
  getGitFileBaseName
} from '../utils/gitFilePresentation'
import type { DiffTabItem, DocumentTabItem, SnapshotTabItem, TabItem } from './PaneTabStore'

export interface TabBadgeDescriptor {
  kind: 'diff' | 'snapshot'
  text: string
  className: string
}

export type RightSidebarOutlineMode = 'headings' | 'symbols'
export type RightSidebarBottomSectionMode = 'properties' | 'references'

export interface TabRightSidebarResolution {
  document: SidebarDocumentContext
  outlineMode: RightSidebarOutlineMode
  bottomSectionMode: RightSidebarBottomSectionMode
}

export interface TabDescriptorContext {
  buffers?: Readonly<Record<string, DocumentBuffer | undefined>>
  diffTabsByKey?: Readonly<Record<string, ResolvedDiffTabState | undefined>>
  snapshotsByKey?: Readonly<Record<string, SnapshotContentState | undefined>>
}

export interface TabDescriptor {
  kind: TabItem['kind']
  id: string
  identityKey: string
  isRenderable: boolean
  label: string
  tooltip: string
  badge: TabBadgeDescriptor | null
  tabClassName: string
  isPreview: boolean
  canPin: boolean
  isDirty: boolean
  filePath: string
  workspaceRootPath: string | null
  documentBufferKey: string | null
  windowTitleContribution: string | null
  supportsFindBar: boolean
  rightSidebar: TabRightSidebarResolution
  logMeta: Record<string, string>
}

export interface ActiveTabContextResolution {
  descriptor: TabDescriptor | null
  windowTitleContribution: string | null
  supportsFindBar: boolean
  rightSidebar: TabRightSidebarResolution
}

export const EMPTY_SIDEBAR_DOCUMENT_CONTEXT: SidebarDocumentContext = {
  documentName: null,
  documentKey: null,
  content: '',
  isMarkdownDocument: false
}

/**
 * Formats the canonical identity key for a snapshot tab request.
 */
export function formatGitSnapshotTabKey(request: GitBlobSnapshotRequest): string {
  const scopePart =
    request.scope.kind === 'git-index'
      ? `git-index:${request.scope.displayRef}`
      : `git-ref:${request.scope.ref}:${request.scope.displayRef}:${request.scope.untrackedParentRef ?? ''}`
  return `snapshot:${scopePart}:${request.stashHash ?? ''}:${request.path}`
}

/**
 * Resolves right-sidebar outline and bottom-section modes from a `SidebarDocumentContext`.
 */
export function resolveSidebarContextModes(document: SidebarDocumentContext): {
  symbolTargetFile: string | null
  outlineMode: RightSidebarOutlineMode
  bottomSectionMode: RightSidebarBottomSectionMode
} {
  const symbolTargetFile = document.diffContext
    ? (document.diffContext.filePath ?? document.documentName)
    : document.documentName
  const isCodeSymbolFile =
    Boolean(symbolTargetFile) && !document.isMarkdownDocument && isSymbolSupportedFile(symbolTargetFile)

  return {
    symbolTargetFile,
    outlineMode: isCodeSymbolFile ? 'symbols' : 'headings',
    bottomSectionMode: isCodeSymbolFile ? 'references' : 'properties'
  }
}

function buildRightSidebarResolution(
  document: SidebarDocumentContext
): TabRightSidebarResolution {
  const { outlineMode, bottomSectionMode } = resolveSidebarContextModes(document)
  return {
    document,
    outlineMode,
    bottomSectionMode
  }
}

function formatVirtualTabClassName(kind: 'diff' | 'snapshot', isPreview: boolean): string {
  return `is-${kind}-tab${isPreview ? ' is-preview' : ''}`
}

interface TabKindHandler<T extends TabItem> {
  getIdentityKey(tab: T): string
  isPreview(tab: T): boolean
  pin(tab: T): T
  toTransferPayload(tab: T): TabTransferPayload
  describe(tab: T, context: TabDescriptorContext): TabDescriptor
}

const documentTabHandler: TabKindHandler<DocumentTabItem> = {
  getIdentityKey: (tab) => tab.bufferKey,
  isPreview: () => false,
  pin: (tab) => tab,
  toTransferPayload: (tab) => ({
    bufferKey: tab.bufferKey,
    ...extractTabViewState(tab)
  }),
  describe: (tab, context) => {
    const buffer = context.buffers?.[tab.bufferKey] ?? null
    const sidebarDocument: SidebarDocumentContext = {
      documentName: buffer?.name ?? null,
      documentKey: buffer?.key ?? null,
      content: buffer?.content ?? '',
      isMarkdownDocument: buffer ? isMarkdownDocument(buffer) : false
    }

    return {
      kind: 'document',
      id: tab.id,
      identityKey: tab.bufferKey,
      isRenderable: Boolean(buffer),
      label: buffer?.name ?? '',
      tooltip: buffer?.path ?? tab.bufferKey,
      badge: null,
      tabClassName: '',
      isPreview: false,
      canPin: false,
      isDirty: Boolean(buffer?.isDirty),
      filePath: buffer?.path ?? tab.bufferKey,
      workspaceRootPath: null,
      documentBufferKey: buffer?.key ?? null,
      windowTitleContribution: buffer?.name ?? null,
      supportsFindBar: Boolean(buffer && !isImageDocument(buffer)),
      rightSidebar: buildRightSidebarResolution(sidebarDocument),
      logMeta: { mode: tab.mode }
    }
  }
}

const diffTabHandler: TabKindHandler<DiffTabItem> = {
  getIdentityKey: (tab) => formatGitDiffTabKey(tab.diff.request),
  isPreview: (tab) => tab.diff.isPreview === true,
  pin: (tab) =>
    tab.diff.isPreview === false
      ? tab
      : {
          ...tab,
          diff: { ...tab.diff, isPreview: false }
        },
  toTransferPayload: (tab) => ({
    kind: 'diff',
    diff: cloneTabTransferDiffState(tab.diff)
  }),
  describe: (tab, context) => {
    const identityKey = formatGitDiffTabKey(tab.diff.request)
    const diffState = context.diffTabsByKey?.[identityKey]?.patch ?? null
    const isPreview = tab.diff.isPreview === true
    const label = getGitDiffTabLabel(tab.diff.request)
    const sidebarDocument: SidebarDocumentContext = {
      documentName: getGitFileBaseName(tab.diff.request.path),
      documentKey: identityKey,
      content: '',
      isMarkdownDocument: false,
      diffContext: {
        rawPatch: diffState?.status === 'loaded' ? diffState.diff.rawPatch : null,
        filePath: tab.diff.request.path,
        status: tab.diff.request.status
      }
    }

    return {
      kind: 'diff',
      id: tab.id,
      identityKey,
      isRenderable: true,
      label,
      tooltip: `${formatGitFileLabel(tab.diff.request)} · ${getGitDiffContextLabel(tab.diff.request)}`,
      badge: {
        kind: 'diff',
        text: 'Diff',
        className: 'tab-diff-badge'
      },
      tabClassName: formatVirtualTabClassName('diff', isPreview),
      isPreview,
      canPin: isPreview,
      isDirty: false,
      filePath: tab.diff.request.path,
      workspaceRootPath: tab.diff.workspaceRootPath ?? null,
      documentBufferKey: null,
      windowTitleContribution: label,
      supportsFindBar: true,
      rightSidebar: buildRightSidebarResolution(sidebarDocument),
      logMeta: { kind: 'diff' }
    }
  }
}

const snapshotTabHandler: TabKindHandler<SnapshotTabItem> = {
  getIdentityKey: (tab) => formatGitSnapshotTabKey(tab.snapshot.request),
  isPreview: (tab) => tab.snapshot.isPreview === true,
  pin: (tab) =>
    tab.snapshot.isPreview === false
      ? tab
      : {
          ...tab,
          snapshot: { ...tab.snapshot, isPreview: false }
        },
  toTransferPayload: (tab) => ({
    kind: 'snapshot',
    snapshot: cloneTabTransferSnapshotState(tab.snapshot)
  }),
  describe: (tab, context) => {
    const identityKey = formatGitSnapshotTabKey(tab.snapshot.request)
    const snapshotState = context.snapshotsByKey?.[identityKey] ?? null
    const isPreview = tab.snapshot.isPreview === true
    const fileName = getGitFileBaseName(tab.snapshot.request.path)
    const displayRef = tab.snapshot.request.scope.displayRef
    const sidebarDocument: SidebarDocumentContext = {
      documentName: fileName,
      documentKey: identityKey,
      content:
        snapshotState?.status === 'loaded' && !snapshotState.snapshot.isBinary
          ? snapshotState.snapshot.content
          : '',
      isMarkdownDocument: false
    }

    return {
      kind: 'snapshot',
      id: tab.id,
      identityKey,
      isRenderable: true,
      label: fileName,
      tooltip: `${tab.snapshot.request.path} · 🔒 ${displayRef}`,
      badge: {
        kind: 'snapshot',
        text: `🔒 ${displayRef}`,
        className: 'tab-snapshot-badge'
      },
      tabClassName: formatVirtualTabClassName('snapshot', isPreview),
      isPreview,
      canPin: isPreview,
      isDirty: false,
      filePath: tab.snapshot.request.path,
      workspaceRootPath: tab.snapshot.workspaceRootPath ?? null,
      documentBufferKey: null,
      windowTitleContribution: `🔒 ${displayRef} · ${fileName}`,
      supportsFindBar: true,
      rightSidebar: buildRightSidebarResolution(sidebarDocument),
      logMeta: { kind: 'snapshot' }
    }
  }
}

const TAB_HANDLERS: {
  [K in TabItem['kind']]: TabKindHandler<Extract<TabItem, { kind: K }>>
} = {
  document: documentTabHandler,
  diff: diffTabHandler,
  snapshot: snapshotTabHandler
}

function getHandler<T extends TabItem>(tab: T): TabKindHandler<T> {
  return TAB_HANDLERS[tab.kind] as unknown as TabKindHandler<T>
}

/**
 * Returns the canonical identity key used to deduplicate or match a tab across panes.
 */
export function getTabIdentityKey(tab: TabItem): string {
  return getHandler(tab).getIdentityKey(tab)
}

/**
 * Returns true if the tab is currently in temporary preview state.
 */
export function isPreviewTab(tab: TabItem): boolean {
  return getHandler(tab).isPreview(tab)
}

/**
 * Promotes a preview tab to pinned state (no-op for document tabs or already-pinned tabs).
 */
export function pinTabItem<T extends TabItem>(tab: T): T {
  return getHandler(tab).pin(tab)
}

/**
 * Converts a tab item into its cross-window transfer payload.
 */
export function toTabTransferPayload(tab: TabItem): TabTransferPayload {
  return getHandler(tab).toTransferPayload(tab)
}

/**
 * Resolves polymorphic UI, sidebar, find-bar, and log metadata for any tab.
 */
export function describeTab(tab: TabItem, context: TabDescriptorContext = {}): TabDescriptor {
  return getHandler(tab).describe(tab, context)
}

/**
 * Resolves window title contribution, find-bar eligibility, and right-sidebar context from the active tab.
 */
export function resolveActiveTabContext(
  activeTab: TabItem | null | undefined,
  context: TabDescriptorContext = {}
): ActiveTabContextResolution {
  if (!activeTab) {
    return {
      descriptor: null,
      windowTitleContribution: null,
      supportsFindBar: false,
      rightSidebar: buildRightSidebarResolution(EMPTY_SIDEBAR_DOCUMENT_CONTEXT)
    }
  }

  const descriptor = describeTab(activeTab, context)
  return {
    descriptor,
    windowTitleContribution: descriptor.windowTitleContribution,
    supportsFindBar: descriptor.supportsFindBar,
    rightSidebar: descriptor.rightSidebar
  }
}
