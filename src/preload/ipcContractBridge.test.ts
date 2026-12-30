import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_APP_CONFIG } from '@shared/config'
import type { SharedBufferHubEvent } from '@shared/documentBuffer'
import type { FrontmatterSchemaLoadResult } from '@shared/frontmatter'
import {
  type AppMenuCommand,
  BUFFER_IPC_CHANNELS,
  CLIPBOARD_IPC_CHANNELS,
  CONFIG_IPC_CHANNELS,
  DIAGRAM_IPC_CHANNELS,
  FRONTMATTER_IPC_CHANNELS,
  GIT_IPC_CHANNELS,
  LOG_IPC_CHANNELS,
  MENU_IPC_CHANNELS,
  SHELL_IPC_CHANNELS,
  TERMINAL_IPC_CHANNELS,
  UPDATE_IPC_CHANNELS,
  type WikiApi,
  type WikiApiPartialStub,
  WINDOW_IPC_CHANNELS,
  WORKSPACE_IPC_CHANNELS,
  WORKSPACE_STATE_IPC_CHANNELS
} from '@shared/ipc'
import { WIKI_IPC_CONTRACT, type IpcEndpoint } from '@shared/ipcContract'
import type { TerminalDataEvent, TerminalExitEvent } from '@shared/terminal'
import type { ActiveTabDragSession } from '@shared/window'
import type { WorkspaceChangeEvent } from '@shared/workspace'
import { createWikiApi, type IpcRendererLike } from './wikiApi'

function createFakeIpcBus(): {
  ipcMain: {
    handle(channel: string, handler: (event: unknown, ...args: unknown[]) => unknown): void
  }
  ipcRenderer: IpcRendererLike
  emitToRenderer(channel: string, ...args: unknown[]): void
  listenerCount(channel: string): number
  invocations: Array<{ channel: string; args: unknown[] }>
} {
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>()
  const listeners = new Map<string, Set<(_event: unknown, ...args: unknown[]) => void>>()
  const invocations: Array<{ channel: string; args: unknown[] }> = []

  return {
    invocations,
    ipcMain: {
      handle(channel, handler) {
        handlers.set(channel, handler)
      }
    },
    ipcRenderer: {
      async invoke(channel, ...args) {
        invocations.push({ channel, args })
        const handler = handlers.get(channel)
        if (!handler) {
          return undefined
        }
        return handler({}, ...args)
      },
      on(channel, listener) {
        let set = listeners.get(channel)
        if (!set) {
          set = new Set()
          listeners.set(channel, set)
        }
        set.add(listener)
      },
      removeListener(channel, listener) {
        listeners.get(channel)?.delete(listener)
      }
    },
    emitToRenderer(channel, ...args) {
      for (const listener of listeners.get(channel) ?? []) {
        listener({}, ...args)
      }
    },
    listenerCount(channel) {
      return listeners.get(channel)?.size ?? 0
    }
  }
}

describe('Declarative IPC contract & generic preload bridge', () => {
  it('covers every declared IPC channel exactly once without duplicates', () => {
    const expectedChannels = [
      ...Object.values(CONFIG_IPC_CHANNELS),
      ...Object.values(WORKSPACE_IPC_CHANNELS),
      ...Object.values(WORKSPACE_STATE_IPC_CHANNELS),
      ...Object.values(FRONTMATTER_IPC_CHANNELS),
      ...Object.values(GIT_IPC_CHANNELS),
      ...Object.values(MENU_IPC_CHANNELS),
      ...Object.values(BUFFER_IPC_CHANNELS),
      ...Object.values(LOG_IPC_CHANNELS),
      ...Object.values(CLIPBOARD_IPC_CHANNELS),
      ...Object.values(SHELL_IPC_CHANNELS),
      ...Object.values(DIAGRAM_IPC_CHANNELS),
      ...Object.values(WINDOW_IPC_CHANNELS),
      ...Object.values(TERMINAL_IPC_CHANNELS),
      ...Object.values(UPDATE_IPC_CHANNELS)
    ]

    const contractChannels: string[] = []
    for (const namespace of Object.values(WIKI_IPC_CONTRACT)) {
      for (const endpoint of Object.values(namespace as Record<string, IpcEndpoint>)) {
        contractChannels.push(endpoint.channel)
      }
    }

    expect(new Set(contractChannels).size).toBe(contractChannels.length)
    expect(contractChannels.sort()).toEqual([...expectedChannels].sort())
  })

  it('routes invoke endpoints across namespaces through ipcRenderer with exact channels and args', async () => {
    const bus = createFakeIpcBus()
    bus.ipcMain.handle(CONFIG_IPC_CHANNELS.update, (_event, patch) => ({
      theme: (patch as { theme?: string }).theme ?? 'light'
    }))
    bus.ipcMain.handle(GIT_IPC_CHANNELS.diff, (_event, workspacePath, request) => ({
      workspacePath,
      request
    }))
    bus.ipcMain.handle(BUFFER_IPC_CHANNELS.saveBuffer, (_event, key, options) => ({
      saved: true,
      key,
      options: options ?? null
    }))
    bus.ipcMain.handle(FRONTMATTER_IPC_CHANNELS.getFieldValues, (_event, fieldKeys) => ({
      fieldKeys: fieldKeys ?? []
    }))
    bus.ipcMain.handle(SHELL_IPC_CHANNELS.openExternalUrl, () => true)

    const api = createWikiApi(bus.ipcRenderer)

    expect(await api.config.update({ theme: 'dark' })).toEqual({ theme: 'dark' })
    expect(
      await api.git.diff('C:\\wiki', { kind: 'staged', path: 'a.md', status: 'M' })
    ).toEqual({
      workspacePath: 'C:\\wiki',
      request: { kind: 'staged', path: 'a.md', status: 'M' }
    })
    expect(await api.buffer.saveBuffer('c:/wiki/a.md')).toEqual({
      saved: true,
      key: 'c:/wiki/a.md',
      options: null
    })
    expect(await api.frontmatter.getFieldValues()).toEqual({ fieldKeys: [] })
    expect(await api.frontmatter.getFieldValues(['labels'])).toEqual({ fieldKeys: ['labels'] })
    expect(await api.shell.openExternalUrl('https://example.com')).toBe(true)

    expect(bus.invocations).toEqual([
      { channel: CONFIG_IPC_CHANNELS.update, args: [{ theme: 'dark' }] },
      {
        channel: GIT_IPC_CHANNELS.diff,
        args: ['C:\\wiki', { kind: 'staged', path: 'a.md', status: 'M' }]
      },
      { channel: BUFFER_IPC_CHANNELS.saveBuffer, args: ['c:/wiki/a.md'] },
      { channel: FRONTMATTER_IPC_CHANNELS.getFieldValues, args: [] },
      { channel: FRONTMATTER_IPC_CHANNELS.getFieldValues, args: [['labels']] },
      { channel: SHELL_IPC_CHANNELS.openExternalUrl, args: ['https://example.com'] }
    ])
  })

  it('propagates invoke errors from ipcMain handler without swallowing them', async () => {
    const bus = createFakeIpcBus()
    bus.ipcMain.handle(WORKSPACE_IPC_CHANNELS.readFile, () => {
      throw new Error('ENOENT: missing file')
    })

    const api = createWikiApi(bus.ipcRenderer)
    await expect(api.workspace.readFile('C:\\wiki\\missing.md')).rejects.toThrow(
      'ENOENT: missing file'
    )
  })

  it('subscribes and unsubscribes all event endpoints without exposing Electron event', () => {
    const bus = createFakeIpcBus()
    const api = createWikiApi(bus.ipcRenderer)

    const configSpy = vi.fn()
    const wsSpy = vi.fn()
    const fmSpy = vi.fn()
    const menuSpy = vi.fn()
    const bufferSpy = vi.fn()
    const dragSpy = vi.fn()
    const closeSpy = vi.fn()
    const termDataSpy = vi.fn()
    const termExitSpy = vi.fn()
    const updateSpy = vi.fn()

    const unsubs = [
      api.config.onChanged(configSpy),
      api.workspace.onChanged(wsSpy),
      api.frontmatter.onSchemaChanged(fmSpy),
      api.menu.onCommand(menuSpy),
      api.buffer.onEvent(bufferSpy),
      api.window.onTabDragStateChanged(dragSpy),
      api.window.onCloseRequested(closeSpy),
      api.terminal.onData(termDataSpy),
      api.terminal.onExit(termExitSpy),
      api.update.onStatusChanged(updateSpy)
    ]

    const cfgPayload = { ...DEFAULT_APP_CONFIG, theme: 'dark' as const }
    const wsPayload: WorkspaceChangeEvent = {
      rootPath: 'C:\\wiki',
      eventType: 'change',
      relativePath: 'note.md'
    }
    const fmPayload: FrontmatterSchemaLoadResult = {
      exists: true,
      path: 'C:\\wiki\\.wiki-editor\\frontmatter.json',
      schema: { version: 1, fields: [] }
    }
    const menuPayload: AppMenuCommand = 'toggle-terminal'
    const bufferPayload: SharedBufferHubEvent = {
      type: 'state-changed',
      snapshot: { buffers: {}, tabCounts: {} }
    }
    const dragPayload: ActiveTabDragSession | null = null
    const termDataPayload: TerminalDataEvent = { sessionId: 't-1', data: 'ok\r\n' }
    const termExitPayload: TerminalExitEvent = { sessionId: 't-1', exitCode: 0 }

    bus.emitToRenderer(CONFIG_IPC_CHANNELS.changed, cfgPayload)
    bus.emitToRenderer(WORKSPACE_IPC_CHANNELS.changed, wsPayload)
    bus.emitToRenderer(FRONTMATTER_IPC_CHANNELS.schemaChanged, fmPayload)
    bus.emitToRenderer(MENU_IPC_CHANNELS.command, menuPayload)
    bus.emitToRenderer(BUFFER_IPC_CHANNELS.event, bufferPayload)
    bus.emitToRenderer(WINDOW_IPC_CHANNELS.dragStateChanged, dragPayload)
    bus.emitToRenderer(WINDOW_IPC_CHANNELS.closeRequested, undefined)
    bus.emitToRenderer(TERMINAL_IPC_CHANNELS.data, termDataPayload)
    bus.emitToRenderer(TERMINAL_IPC_CHANNELS.exit, termExitPayload)
    bus.emitToRenderer(UPDATE_IPC_CHANNELS.statusChanged, { state: 'idle' })

    expect(configSpy).toHaveBeenCalledWith(cfgPayload)
    expect(wsSpy).toHaveBeenCalledWith(wsPayload)
    expect(fmSpy).toHaveBeenCalledWith(fmPayload)
    expect(menuSpy).toHaveBeenCalledWith(menuPayload)
    expect(bufferSpy).toHaveBeenCalledWith(bufferPayload)
    expect(updateSpy).toHaveBeenCalledWith({ state: 'idle' })
    expect(dragSpy).toHaveBeenCalledWith(null)
    expect(closeSpy).toHaveBeenCalledWith()
    expect(termDataSpy).toHaveBeenCalledWith(termDataPayload)
    expect(termExitSpy).toHaveBeenCalledWith(termExitPayload)

    for (const unsub of unsubs) {
      unsub()
    }

    expect(bus.listenerCount(CONFIG_IPC_CHANNELS.changed)).toBe(0)
    expect(bus.listenerCount(WORKSPACE_IPC_CHANNELS.changed)).toBe(0)
    expect(bus.listenerCount(FRONTMATTER_IPC_CHANNELS.schemaChanged)).toBe(0)
    expect(bus.listenerCount(MENU_IPC_CHANNELS.command)).toBe(0)
    expect(bus.listenerCount(BUFFER_IPC_CHANNELS.event)).toBe(0)
    expect(bus.listenerCount(WINDOW_IPC_CHANNELS.dragStateChanged)).toBe(0)
    expect(bus.listenerCount(WINDOW_IPC_CHANNELS.closeRequested)).toBe(0)
    expect(bus.listenerCount(TERMINAL_IPC_CHANNELS.data)).toBe(0)
    expect(bus.listenerCount(TERMINAL_IPC_CHANNELS.exit)).toBe(0)

    bus.emitToRenderer(CONFIG_IPC_CHANNELS.changed, DEFAULT_APP_CONFIG)
    expect(configSpy).toHaveBeenCalledTimes(1)
  })

  it('resolves window.role synchronously from query string with main fallback', () => {
    const bus = createFakeIpcBus()

    expect(createWikiApi(bus.ipcRenderer).window.role).toBe('main')
    expect(createWikiApi(bus.ipcRenderer, '').window.role).toBe('main')
    expect(createWikiApi(bus.ipcRenderer, '?windowRole=main').window.role).toBe('main')
    expect(createWikiApi(bus.ipcRenderer, '?foo=1&windowRole=auxiliary').window.role).toBe(
      'auxiliary'
    )
    expect(createWikiApi(bus.ipcRenderer, '?windowRole=invalid').window.role).toBe('main')
    expect(createWikiApi(bus.ipcRenderer, {}, '?windowRole=auxiliary').window.role).toBe(
      'auxiliary'
    )
  })

  it('derives all WikiApi namespaces and methods as required and exposes WikiApiPartialStub for unit test doubles', () => {
    const bus = createFakeIpcBus()
    const api: WikiApi = createWikiApi(bus.ipcRenderer)

    type AssertNonOptional<T> = undefined extends T ? never : true
    const assertions: [
      AssertNonOptional<WikiApi['workspaceState']>,
      AssertNonOptional<WikiApi['frontmatter']>,
      AssertNonOptional<WikiApi['log']>,
      AssertNonOptional<WikiApi['clipboard']>,
      AssertNonOptional<WikiApi['shell']>,
      AssertNonOptional<WikiApi['window']>,
      AssertNonOptional<WikiApi['diagram']>,
      AssertNonOptional<WikiApi['terminal']>,
      AssertNonOptional<WikiApi['update']>,
      AssertNonOptional<WikiApi['workspace']['openInNewWindow']>,
      AssertNonOptional<WikiApi['workspace']['focusIfOpen']>,
      AssertNonOptional<WikiApi['workspace']['search']>,
      AssertNonOptional<WikiApi['workspace']['searchSymbols']>,
      AssertNonOptional<WikiApi['frontmatter']['getFieldValues']>,
      AssertNonOptional<WikiApi['menu']['runAction']>,
      AssertNonOptional<WikiApi['window']['setCloseFlushEnabled']>
    ] = [
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true
    ]
    expect(assertions).toHaveLength(16)

    const partialStub: WikiApiPartialStub = {
      shell: { openExternalUrl: async () => true },
      frontmatter: { getFieldValues: async () => ({ valuesByField: {} }) }
    }
    expect(partialStub.shell?.openExternalUrl).toBeDefined()
    expect(typeof api.window.setCloseFlushEnabled).toBe('function')
    expect(typeof api.menu.runAction).toBe('function')
    expect(typeof api.workspace.openInNewWindow).toBe('function')
    expect(typeof api.workspace.focusIfOpen).toBe('function')
    expect(typeof api.workspace.search).toBe('function')
    expect(typeof api.workspace.searchSymbols).toBe('function')
    expect(typeof api.frontmatter.getFieldValues).toBe('function')
  })

  it('guards workspace.getPathForFile when resolver is omitted or throws', () => {
    const bus = createFakeIpcBus()
    const file = { name: 'pic.png' } as File

    const defaultApi = createWikiApi(bus.ipcRenderer)
    expect(defaultApi.workspace.getPathForFile(file)).toBe('')

    const throwingApi = createWikiApi(bus.ipcRenderer, {
      getPathForFile: () => {
        throw new Error('webUtils unavailable')
      }
    })
    expect(throwingApi.workspace.getPathForFile(file)).toBe('')

    const workingApi = createWikiApi(bus.ipcRenderer, {
      getPathForFile: (target) => `C:\\drops\\${target.name}`
    })
    expect(workingApi.workspace.getPathForFile(file)).toBe('C:\\drops\\pic.png')
  })
})
