import type { IpcRendererLike } from '../../preload/wikiApi'
import type { IpcMainLike } from './ipcHelpers'
import type { BufferWebContentsLike } from './registerBufferIpc'

type IpcMainHandler = (event: unknown, ...args: unknown[]) => unknown
type IpcRendererListener = (event: unknown, ...args: unknown[]) => void

export interface InMemoryLoopbackRenderer {
  readonly sender: BufferWebContentsLike
  readonly ipcRenderer: IpcRendererLike
  getListenerCount(channel: string): number
  destroy(): void
}

export interface InMemoryIpcLoopback {
  readonly ipcMain: IpcMainLike
  createRenderer(options?: { id?: number }): InMemoryLoopbackRenderer
  dispose(): void
}

/**
 * Creates an in-memory Electron IPC loopback connecting IpcMainLike handlers
 * with one or more IpcRendererLike/WebContentsLike renderer endpoints at the exact
 * seam used by createWikiApi and registerMainIpc.
 */
export function createInMemoryIpcLoopback(): InMemoryIpcLoopback {
  const handlers = new Map<string, IpcMainHandler>()
  const renderers = new Set<InMemoryLoopbackRenderer>()
  let nextSenderId = 1

  const ipcMain: IpcMainLike = {
    handle(channel, listener) {
      if (handlers.has(channel)) {
        throw new Error(`Attempted to register a second handler for '${channel}'`)
      }
      handlers.set(channel, listener)
    },
    removeHandler(channel) {
      handlers.delete(channel)
    }
  }

  const createRenderer = (options?: { id?: number }): InMemoryLoopbackRenderer => {
    const id = options?.id ?? nextSenderId++
    const listenersByChannel = new Map<string, Set<IpcRendererListener>>()
    const destroyedListeners = new Set<() => void>()
    let destroyed = false

    const sender: BufferWebContentsLike = {
      id,
      isDestroyed: () => destroyed,
      send(channel, ...args) {
        if (destroyed) {
          return
        }
        const listeners = listenersByChannel.get(channel)
        if (!listeners || listeners.size === 0) {
          return
        }
        const event = { sender }
        for (const listener of [...listeners]) {
          listener(event, ...args)
        }
      },
      once(eventName, listener) {
        if (eventName !== 'destroyed') {
          return
        }
        if (destroyed) {
          listener()
          return
        }
        destroyedListeners.add(listener)
      }
    }

    const ipcRenderer: IpcRendererLike = {
      invoke(channel, ...args) {
        const handler = handlers.get(channel)
        if (!handler) {
          return Promise.reject(new Error(`No handler registered for ${channel}`))
        }
        try {
          return Promise.resolve(handler({ sender }, ...args))
        } catch (error) {
          return Promise.reject(error)
        }
      },
      on(channel, listener) {
        if (destroyed) {
          return
        }
        let listeners = listenersByChannel.get(channel)
        if (!listeners) {
          listeners = new Set()
          listenersByChannel.set(channel, listeners)
        }
        listeners.add(listener)
      },
      removeListener(channel, listener) {
        const listeners = listenersByChannel.get(channel)
        if (!listeners) {
          return
        }
        listeners.delete(listener)
        if (listeners.size === 0) {
          listenersByChannel.delete(channel)
        }
      }
    }

    const endpoint: InMemoryLoopbackRenderer = {
      sender,
      ipcRenderer,
      getListenerCount(channel) {
        return listenersByChannel.get(channel)?.size ?? 0
      },
      destroy() {
        if (destroyed) {
          return
        }
        destroyed = true
        listenersByChannel.clear()
        const toNotify = [...destroyedListeners]
        destroyedListeners.clear()
        for (const listener of toNotify) {
          listener()
        }
        renderers.delete(endpoint)
      }
    }

    renderers.add(endpoint)
    return endpoint
  }

  return {
    ipcMain,
    createRenderer,
    dispose() {
      for (const endpoint of [...renderers]) {
        endpoint.destroy()
      }
      handlers.clear()
    }
  }
}
