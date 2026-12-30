import { describe, expect, it, vi } from 'vitest'
import { createWikiApi } from '../../preload/wikiApi'
import { WINDOW_ROLE_QUERY_PARAM } from '@shared/window'
import { createInMemoryIpcLoopback } from './inMemoryIpcLoopback'

describe('inMemoryIpcLoopback', () => {
  it('routes renderer invoke calls to registered main handlers with sender metadata', async () => {
    const loopback = createInMemoryIpcLoopback()
    const mainWin = loopback.createRenderer()
    const auxWin = loopback.createRenderer()

    const seenSenders: unknown[] = []
    loopback.ipcMain.handle('test:echo', (event, value: unknown) => {
      seenSenders.push((event as { sender: unknown }).sender)
      return { echoed: value }
    })

    await expect(mainWin.ipcRenderer.invoke('test:echo', 'hello')).resolves.toEqual({
      echoed: 'hello'
    })
    await expect(auxWin.ipcRenderer.invoke('test:echo', 'world')).resolves.toEqual({
      echoed: 'world'
    })

    expect(seenSenders).toEqual([mainWin.sender, auxWin.sender])
    expect(mainWin.sender.id).not.toBe(auxWin.sender.id)

    const mainApi = createWikiApi(mainWin.ipcRenderer, {}, `?${WINDOW_ROLE_QUERY_PARAM}=main`)
    const auxApi = createWikiApi(auxWin.ipcRenderer, {}, `?${WINDOW_ROLE_QUERY_PARAM}=auxiliary`)
    expect(mainApi.window.role).toBe('main')
    expect(auxApi.window.role).toBe('auxiliary')

    loopback.dispose()
  })

  it('rejects missing handlers, duplicate registrations, and synchronous handler errors', async () => {
    const loopback = createInMemoryIpcLoopback()
    const renderer = loopback.createRenderer()

    await expect(renderer.ipcRenderer.invoke('test:missing')).rejects.toThrow(
      'No handler registered for test:missing'
    )

    loopback.ipcMain.handle('test:boom', () => {
      throw new Error('sync boom')
    })

    expect(() => {
      loopback.ipcMain.handle('test:boom', () => 'duplicate')
    }).toThrow(/already registered|second handler/i)

    await expect(renderer.ipcRenderer.invoke('test:boom')).rejects.toThrow('sync boom')

    loopback.ipcMain.removeHandler('test:boom')
    await expect(renderer.ipcRenderer.invoke('test:boom')).rejects.toThrow(
      'No handler registered for test:boom'
    )

    loopback.dispose()
  })

  it('delivers main-to-renderer events, tracks listener counts, and tears down cleanly on destroy', () => {
    const loopback = createInMemoryIpcLoopback()
    const renderer = loopback.createRenderer()
    const onDestroyed = vi.fn()
    renderer.sender.once?.('destroyed', onDestroyed)

    const received: unknown[] = []
    const listener = (_event: unknown, payload: unknown): void => {
      received.push(payload)
    }

    renderer.ipcRenderer.on('test:event', listener)
    expect(renderer.getListenerCount('test:event')).toBe(1)

    renderer.sender.send('test:event', { step: 1 })
    expect(received).toEqual([{ step: 1 }])

    renderer.ipcRenderer.removeListener('test:event', listener)
    expect(renderer.getListenerCount('test:event')).toBe(0)

    renderer.sender.send('test:event', { step: 2 })
    expect(received).toEqual([{ step: 1 }])

    // Re-subscribe then destroy sender -> fires destroyed once, clears listeners, stops sends
    renderer.ipcRenderer.on('test:event', listener)
    expect(renderer.getListenerCount('test:event')).toBe(1)
    expect(renderer.sender.isDestroyed()).toBe(false)

    renderer.destroy()
    renderer.destroy() // idempotent

    expect(renderer.sender.isDestroyed()).toBe(true)
    expect(onDestroyed).toHaveBeenCalledTimes(1)
    expect(renderer.getListenerCount('test:event')).toBe(0)

    renderer.sender.send('test:event', { step: 3 })
    expect(received).toEqual([{ step: 1 }])

    loopback.dispose()
  })
})
