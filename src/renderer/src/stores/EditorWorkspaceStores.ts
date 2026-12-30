import { DocumentBufferStore } from '@shared/documentBufferStore'
import { TEXT_ENCODING_LABELS, type TextEncoding, type UnencodableCharsInfo } from '@shared/encoding'
import { toErrorMessage } from '@shared/errors'
import type { WikiApi } from '@shared/ipc'
import type { WindowInitContext } from '@shared/window'
import { logRendererInfo } from '../logging/rendererLogger'
import type { ConfirmActionDialogRequest } from '../utils/confirmPrompts'
import {
  PaneNavigationCoordinator,
  type PaneNavigationRuntimeSource
} from './PaneNavigationCoordinator'
import { PaneTabStore, type PaneTabTransition, type TabItem } from './PaneTabStore'
import {
  type DirtyTabClosePrompt,
  RendererBufferSyncClient
} from './RendererBufferSyncClient'
import { RendererTabDragController } from './RendererTabDragController'
import { describeTab } from './tabDescriptor'

export function logPaneTabTransition(
  bufferStore: DocumentBufferStore,
  transition: PaneTabTransition
): void {
  const describeTransitionTab = (tab: TabItem) =>
    describeTab(tab, { buffers: bufferStore.getSnapshot() })

  switch (transition.type) {
    case 'tab-opened': {
      const desc = describeTransitionTab(transition.tab)
      logRendererInfo('ui', 'Tab opened', {
        paneId: transition.paneId,
        tabId: transition.tab.id,
        filePath: desc.filePath,
        ...desc.logMeta
      })
      return
    }
    case 'tab-duplicated': {
      const desc = describeTransitionTab(transition.tab)
      logRendererInfo('ui', 'Tab duplicated', {
        sourcePaneId: transition.sourcePaneId,
        targetPaneId: transition.targetPaneId,
        sourceTabId: transition.sourceTabId,
        tabId: transition.tab.id,
        filePath: desc.filePath,
        ...desc.logMeta
      })
      return
    }
    case 'tab-switched': {
      const desc = describeTransitionTab(transition.tab)
      logRendererInfo('ui', 'Tab switched', {
        paneId: transition.paneId,
        tabId: transition.tab.id,
        filePath: desc.filePath,
        ...desc.logMeta
      })
      return
    }
    case 'tab-moved':
      logRendererInfo('ui', 'Tab moved', {
        sourcePaneId: transition.sourcePaneId,
        targetPaneId: transition.targetPaneId,
        tabId: transition.tab.id,
        filePath: describeTransitionTab(transition.tab).filePath,
        ...(transition.targetIndex !== undefined ? { targetIndex: transition.targetIndex } : {})
      })
      return
    case 'tab-closed':
      logRendererInfo('ui', 'Tab closed', {
        paneId: transition.paneId,
        tabId: transition.closedTab.id,
        filePath: describeTransitionTab(transition.closedTab).filePath,
        isLastReferenceForBuffer: transition.isLastReferenceForBuffer
      })
      return
    case 'editor-mode-changed':
      logRendererInfo('ui', 'Editor mode changed', {
        paneId: transition.paneId,
        tabId: transition.tab.id,
        filePath: describeTransitionTab(transition.tab).filePath,
        from: transition.from,
        to: transition.to
      })
      return
    case 'split-mode-changed':
      logRendererInfo('ui', 'Split mode changed', {
        from: transition.from,
        to: transition.to
      })
      return
  }
}

async function confirmLossySaveDialog(
  onConfirmAction: ((request: ConfirmActionDialogRequest) => Promise<boolean>) | undefined,
  bufferName: string,
  encoding: TextEncoding,
  unencodableChars: UnencodableCharsInfo
): Promise<boolean> {
  if (!onConfirmAction) return false
  const label = TEXT_ENCODING_LABELS[encoding]
  const samplePreview = unencodableChars.samples.join(' ')
  return onConfirmAction({
    title: '표현할 수 없는 문자 포함',
    message:
      `"${bufferName}"에 ${label} 인코딩으로 표현할 수 없는 문자 ${unencodableChars.count}개` +
      (samplePreview ? `(${samplePreview})` : '') +
      `가 포함되어 있습니다. 그대로 저장하면 해당 문자가 '?'로 대체됩니다. 계속 저장할까요?`,
    confirmLabel: "'?'로 대체하여 저장",
    confirmTone: 'danger'
  })
}

async function confirmReopenWithEncodingDialog(
  onConfirmAction: ((request: ConfirmActionDialogRequest) => Promise<boolean>) | undefined,
  bufferName: string,
  targetEncoding: TextEncoding
): Promise<boolean> {
  if (!onConfirmAction) return false
  const label = TEXT_ENCODING_LABELS[targetEncoding]
  return onConfirmAction({
    title: '인코딩으로 다시 열기',
    message: `"${bufferName}"에 저장하지 않은 변경 사항이 있습니다. ${label} 인코딩으로 다시 열면 변경 사항이 사라집니다. 계속할까요?`,
    confirmLabel: '다시 열기',
    confirmTone: 'danger'
  })
}

export interface EditorWorkspaceStores {
  bufferStore: DocumentBufferStore
  tabStore: PaneTabStore
  syncClient: RendererBufferSyncClient
  tabDragController: RendererTabDragController
  navigation: PaneNavigationCoordinator
  reopenBufferWithEncoding: (bufferKey: string, targetEncoding: TextEncoding) => Promise<boolean>
}

export interface CreateEditorWorkspaceStoresOptions {
  wikiApi: Pick<WikiApi, 'buffer' | 'window' | 'workspace' | 'git' | 'shell'>
  loadInitContext?: () => Promise<WindowInitContext | null>
  onWorkspaceSaved?: () => void
  onError: (message: string | null, error?: unknown) => void
  onConfirmCloseDirtyTab: (request: DirtyTabClosePrompt) => void
  onConfirmAction?: (request: ConfirmActionDialogRequest) => Promise<boolean>
  navigationRuntime?: PaneNavigationRuntimeSource
}

/**
 * Creates the core non-React stores and coordinators for an editor workspace.
 */
export function createEditorWorkspaceStores({
  wikiApi,
  loadInitContext,
  onWorkspaceSaved,
  onError,
  onConfirmCloseDirtyTab,
  onConfirmAction,
  navigationRuntime
}: CreateEditorWorkspaceStoresOptions): EditorWorkspaceStores {
  const bufferStore = new DocumentBufferStore()
  const tabStore = new PaneTabStore({
    onTransition: (transition) => logPaneTabTransition(bufferStore, transition)
  })
  const syncClient = new RendererBufferSyncClient({
    bufferStore,
    tabStore,
    bufferApi: wikiApi.buffer,
    windowApi: wikiApi.window,
    loadInitContext,
    onWorkspaceSaved,
    onError,
    onConfirmCloseDirtyTab,
    onConfirmLossySave: ({ bufferName, encoding, unencodableChars }) =>
      confirmLossySaveDialog(onConfirmAction, bufferName, encoding, unencodableChars)
  })
  const reopenBufferWithEncoding = async (
    bufferKey: string,
    targetEncoding: TextEncoding
  ): Promise<boolean> => {
    try {
      const buffer = bufferStore.getBuffer(bufferKey)
      if (!buffer) return false
      if (buffer.isDirty) {
        const confirmed = await confirmReopenWithEncodingDialog(
          onConfirmAction,
          buffer.name,
          targetEncoding
        )
        if (!confirmed) return false
      }
      onError(null)
      await syncClient.reopenWithEncoding(bufferKey, targetEncoding)
      return true
    } catch (error: unknown) {
      onError(toErrorMessage(error, '인코딩으로 다시 열기에 실패했습니다.'), error)
      return false
    }
  }
  const tabDragController = new RendererTabDragController({
    tabStore,
    bufferSync: syncClient,
    windowApi: wikiApi.window,
    onError
  })
  const navigation = new PaneNavigationCoordinator({
    tabStore,
    bufferStore,
    openWorkspaceFile: syncClient.openWorkspaceFile,
    searchSymbols: (request) =>
      wikiApi.workspace.searchSymbols?.(request) ?? Promise.resolve([]),
    readWorkspaceFile: (absPath) => wikiApi.workspace.readFile(absPath),
    readGitBlobSnapshot: (rootPath, request) => wikiApi.git.readBlobSnapshot(rootPath, request),
    openExternalUrl: (url) =>
      wikiApi.shell?.openExternalUrl
        ? wikiApi.shell.openExternalUrl(url)
        : Promise.resolve(false),
    reportErrorBanner: onError,
    runtime: navigationRuntime
  })

  return {
    bufferStore,
    tabStore,
    syncClient,
    tabDragController,
    navigation,
    reopenBufferWithEncoding
  }
}
