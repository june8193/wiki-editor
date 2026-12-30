import { describe, expect, it, vi } from 'vitest'
import {
  createMockDocumentBuffer,
  createMockWindowWikiApi
} from '../test/windowSessionTestHelpers'
import { createEditorWorkspaceStores } from './EditorWorkspaceStores'

const NOTE_PATH = 'C:/wiki/note.md'
const NOTE_KEY = `ws:${NOTE_PATH}`

describe('EditorWorkspaceStores encoding confirmation orchestration', () => {
  it('prompts danger confirm before reopening a dirty buffer and cancels without calling IPC', async () => {
    const { wikiApi, reopenWithEncoding } = createMockWindowWikiApi()
    const onError = vi.fn()
    const onConfirmAction = vi.fn(async () => false)

    const stores = createEditorWorkspaceStores({
      wikiApi,
      onError,
      onConfirmCloseDirtyTab: vi.fn(),
      onConfirmAction
    })
    const stop = stores.syncClient.start()
    try {
      stores.bufferStore.upsertBuffer(
        createMockDocumentBuffer(NOTE_PATH, 'modified', { savedContent: '안녕', isDirty: true })
      )

      const reopened = await stores.reopenBufferWithEncoding(NOTE_KEY, 'euc-kr')

      expect(reopened).toBe(false)
      expect(onConfirmAction).toHaveBeenCalledTimes(1)
      expect(onConfirmAction).toHaveBeenCalledWith(
        expect.objectContaining({
          title: '인코딩으로 다시 열기',
          message: expect.stringContaining('EUC-KR'),
          confirmLabel: '다시 열기',
          confirmTone: 'danger'
        })
      )
      expect(reopenWithEncoding).not.toHaveBeenCalled()
      expect(onError).not.toHaveBeenCalled()
    } finally {
      stop()
    }
  })

  it('clears error and reopens a dirty buffer after user confirms, and skips confirm when clean', async () => {
    const { wikiApi, reopenWithEncoding } = createMockWindowWikiApi()
    const onError = vi.fn()
    const onConfirmAction = vi.fn(async () => true)

    const stores = createEditorWorkspaceStores({
      wikiApi,
      onError,
      onConfirmCloseDirtyTab: vi.fn(),
      onConfirmAction
    })
    const stop = stores.syncClient.start()
    try {
      stores.bufferStore.upsertBuffer(
        createMockDocumentBuffer(NOTE_PATH, 'modified', { savedContent: '안녕', isDirty: true })
      )
      expect(await stores.reopenBufferWithEncoding(NOTE_KEY, 'euc-kr')).toBe(true)
      expect(onConfirmAction).toHaveBeenCalledTimes(1)
      expect(onError).toHaveBeenCalledWith(null)
      expect(reopenWithEncoding).toHaveBeenCalledTimes(1)

      onConfirmAction.mockClear()
      reopenWithEncoding.mockClear()
      stores.bufferStore.upsertBuffer(createMockDocumentBuffer(NOTE_PATH, '안녕', { isDirty: false }))

      expect(await stores.reopenBufferWithEncoding(NOTE_KEY, 'utf-8')).toBe(true)
      expect(onConfirmAction).not.toHaveBeenCalled()
      expect(reopenWithEncoding).toHaveBeenCalledWith(NOTE_KEY, 'utf-8')
    } finally {
      stop()
    }
  })

  it('refuses dirty reopen when onConfirmAction is omitted and reports IPC errors cleanly', async () => {
    const { wikiApi, reopenWithEncoding } = createMockWindowWikiApi()
    const onError = vi.fn()

    const storesWithoutConfirm = createEditorWorkspaceStores({
      wikiApi,
      onError,
      onConfirmCloseDirtyTab: vi.fn()
    })
    const stop = storesWithoutConfirm.syncClient.start()
    try {
      storesWithoutConfirm.bufferStore.upsertBuffer(
        createMockDocumentBuffer(NOTE_PATH, 'dirty', { savedContent: 'clean', isDirty: true })
      )
      expect(await storesWithoutConfirm.reopenBufferWithEncoding(NOTE_KEY, 'euc-kr')).toBe(false)
      expect(reopenWithEncoding).not.toHaveBeenCalled()

      reopenWithEncoding.mockRejectedValueOnce(new Error('disk error'))
      storesWithoutConfirm.bufferStore.upsertBuffer(
        createMockDocumentBuffer(NOTE_PATH, 'clean', { isDirty: false })
      )
      expect(await storesWithoutConfirm.reopenBufferWithEncoding(NOTE_KEY, 'euc-kr')).toBe(false)
      expect(onError).toHaveBeenLastCalledWith('disk error', expect.any(Error))
    } finally {
      stop()
    }
  })

  it('prompts danger lossy-save confirm with unencodable sample preview and retries with allowLossy on confirm', async () => {
    const { wikiApi, saveBuffer } = createMockWindowWikiApi()
    const onConfirmAction = vi.fn(async () => true)
    const dirtyBuf = createMockDocumentBuffer(NOTE_PATH, 'hello 😀', {
      savedContent: 'hello',
      encoding: 'euc-kr',
      savedEncoding: 'euc-kr',
      isDirty: true
    })
    saveBuffer
      .mockResolvedValueOnce({
        ok: false,
        buffer: dirtyBuf,
        unencodableChars: { count: 1, samples: ['😀'] }
      } as never)
      .mockResolvedValueOnce({
        ok: true,
        buffer: { ...dirtyBuf, content: 'hello ?', savedContent: 'hello ?', isDirty: false }
      } as never)

    const stores = createEditorWorkspaceStores({
      wikiApi,
      onError: vi.fn(),
      onConfirmCloseDirtyTab: vi.fn(),
      onConfirmAction
    })
    const stop = stores.syncClient.start()
    try {
      stores.bufferStore.upsertBuffer(dirtyBuf)
      stores.tabStore.openTab(dirtyBuf.key, { paneId: 'primary', mode: 'raw' })
      stores.syncClient.saveBufferByKey(dirtyBuf.key)

      await vi.waitFor(() => {
        expect(onConfirmAction).toHaveBeenCalledTimes(1)
        expect(saveBuffer).toHaveBeenCalledTimes(2)
      })
      expect(onConfirmAction).toHaveBeenCalledWith(
        expect.objectContaining({
          title: '표현할 수 없는 문자 포함',
          message: expect.stringContaining('😀'),
          confirmLabel: "'?'로 대체하여 저장",
          confirmTone: 'danger'
        })
      )
      expect(saveBuffer).toHaveBeenLastCalledWith(dirtyBuf.key, { allowLossy: true })
    } finally {
      stop()
    }
  })
})
