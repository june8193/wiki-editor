import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WindowInitContext } from '@shared/window'
import {
  createMockDocumentBuffer,
  createMockWindowWikiApi
} from '../test/windowSessionTestHelpers'
import { AuxiliaryWindowSession } from './AuxiliaryWindowSession'

function createAuxiliaryHarness(initContext: WindowInitContext) {
  const { wikiApi, autoSavePausedCalls } = createMockWindowWikiApi({
    role: 'auxiliary',
    windowId: 2,
    initContext
  })
  const confirm = {
    confirmAction: vi.fn(async () => true),
    confirmCloseDirtyTab: vi.fn(),
    isDialogOpen: vi.fn(() => false)
  }
  const session = new AuxiliaryWindowSession({
    wikiApi,
    confirm,
    ui: { reportError: vi.fn() }
  })

  return { session, wikiApi, confirm, autoSavePausedCalls }
}

describe('AuxiliaryWindowSession', () => {
  const sessions: AuxiliaryWindowSession[] = []

  afterEach(() => {
    while (sessions.length > 0) {
      sessions.pop()?.dispose()
    }
  })

  it('loads initial workspace context, derives workspace root from detached tabs, and hydrates virtual tabs', async () => {
    const harness = createAuxiliaryHarness({
      role: 'auxiliary',
      initialWorkspacePath: 'C:/wiki/init',
      initialTabs: []
    })
    sessions.push(harness.session)

    const stop = harness.session.start()

    await vi.waitFor(() => {
      expect(harness.session.getSnapshot().initWorkspaceRootPath).toBe('C:/wiki/init')
      expect(harness.session.getSnapshot().titleWorkspaceRootPath).toBe('C:/wiki/init')
    })

    // Opening a diff tab from another workspace updates derived workspaceRootPath and feeds navigation directly
    harness.session.editorStores.tabStore.openDiffTab(
      {
        kind: 'commit',
        commitHash: 'abc1234',
        shortHash: 'abc1234',
        path: 'src/app.ts',
        status: 'M'
      },
      { paneId: 'primary', workspaceRootPath: 'C:/wiki/repo' }
    )

    expect(harness.session.getSnapshot().workspaceRootPath).toBe('C:/wiki/repo')
    expect(harness.session.getSnapshot().titleWorkspaceRootPath).toBe('C:/wiki/init')
    expect(harness.session.editorStores.navigation.resolveActivePaletteScope().workspaceRootPath).toBe(
      'C:/wiki/repo'
    )

    await vi.waitFor(() => {
      expect(Object.keys(harness.session.virtualTabs.getSnapshot().diffTabsByKey)).toHaveLength(1)
    })

    // Switching active tab to a document tab without its own root falls back to scanning open tabs
    harness.session.editorStores.tabStore.openTab('ws:C:/wiki/repo/note.md', {
      paneId: 'primary',
      mode: 'raw'
    })
    expect(harness.session.getSnapshot().workspaceRootPath).toBe('C:/wiki/repo')

    stop()
  })

  it('falls back titleWorkspaceRootPath to derived tab root when init context omits initialWorkspacePath', async () => {
    const harness = createAuxiliaryHarness({
      role: 'auxiliary',
      initialWorkspacePath: null,
      initialTabs: []
    })
    sessions.push(harness.session)

    const stop = harness.session.start()
    harness.session.editorStores.tabStore.openDiffTab(
      {
        kind: 'commit',
        commitHash: 'def5678',
        shortHash: 'def5678',
        path: 'docs/a.md',
        status: 'M'
      },
      { paneId: 'secondary', workspaceRootPath: 'C:/wiki/docs' }
    )

    expect(harness.session.getSnapshot().workspaceRootPath).toBe('C:/wiki/docs')
    expect(harness.session.getSnapshot().titleWorkspaceRootPath).toBe('C:/wiki/docs')
    stop()
  })

  it('syncs auto-save pause state with frame dialog state and keeps navigation alive after StrictMode remount', async () => {
    const harness = createAuxiliaryHarness({
      role: 'auxiliary',
      initialWorkspacePath: 'C:/wiki/init',
      initialTabs: []
    })
    sessions.push(harness.session)

    const stop1 = harness.session.start()
    expect(harness.autoSavePausedCalls).toEqual([false])

    harness.session.setFrameDialogOpen(true)
    expect(harness.session.getSnapshot().isAutoSavePaused).toBe(true)
    expect(harness.autoSavePausedCalls).toEqual([false, true])

    // Simulate StrictMode unmount/remount before initContext promise settles
    // Verify PaneNavigationCoordinator stays subscribed (both internal & external listeners) after remount
    const navListener = vi.fn()
    const unsubNav = harness.session.editorStores.navigation.subscribe(navListener)
    stop1()
    const stop2 = harness.session.start()
    await vi.waitFor(() => {
      expect(harness.session.getSnapshot().initWorkspaceRootPath).toBe('C:/wiki/init')
    })

    const buf = createMockDocumentBuffer('C:/wiki/init/remount.md', '# Hello\nWorld')
    harness.session.editorStores.bufferStore.upsertBuffer(buf)
    harness.session.editorStores.tabStore.openTab(buf.key, { paneId: 'primary', mode: 'raw' })
    harness.session.editorStores.navigation.navigateMarkdownLink(
      'primary',
      harness.session.editorStores.tabStore.getActiveTab('primary')!.id,
      '#hello'
    )
    expect(harness.session.editorStores.navigation.getSnapshot().jumpTargetByPane.primary?.kind).toBe(
      'outline'
    )
    expect(navListener).toHaveBeenCalled()
    // Editing the buffer should auto-invalidate the pending outline jump (proves subscriptions re-attached)
    harness.session.editorStores.bufferStore.upsertBuffer({ ...buf, content: '# Changed\nWorld' })
    expect(harness.session.editorStores.navigation.getSnapshot().jumpTargetByPane.primary).toBeNull()
    unsubNav()

    harness.session.setFrameDialogOpen(false)
    expect(harness.session.getSnapshot().isAutoSavePaused).toBe(false)

    stop2()
  })

  it('exposes closeGuard and unified encoding reopen confirm through shared core session', async () => {
    const harness = createAuxiliaryHarness({
      role: 'auxiliary',
      initialWorkspacePath: 'C:/wiki/init',
      initialTabs: []
    })
    sessions.push(harness.session)
    harness.confirm.confirmAction.mockResolvedValueOnce(false)

    const stop = harness.session.start()
    const dirtyBuf = createMockDocumentBuffer('C:/wiki/init/note.md', 'modified', {
      savedContent: 'original',
      isDirty: true
    })
    harness.session.editorStores.bufferStore.upsertBuffer(dirtyBuf)
    harness.session.editorStores.tabStore.openTab(dirtyBuf.key, {
      paneId: 'primary',
      mode: 'raw'
    })

    expect(typeof harness.session.closeGuard.getDirtySummary).toBe('function')
    expect(typeof harness.session.closeGuard.saveDirtyBuffers).toBe('function')
    const reopened = await harness.session.editorStores.reopenBufferWithEncoding(
      dirtyBuf.key,
      'euc-kr'
    )
    expect(reopened).toBe(false)
    expect(harness.confirm.confirmAction).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '인코딩으로 다시 열기',
        confirmTone: 'danger'
      })
    )
    stop()
  })
})
