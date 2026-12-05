import type { WikiApi } from '@shared/ipc'
import {
  WIKI_IPC_CONTRACT,
  type IpcEndpoint,
  type IpcEventEndpoint,
  type IpcNamespaceApi
} from '@shared/ipcContract'
import { resolveWindowRole, WINDOW_ROLE_QUERY_PARAM, type WindowRole } from '@shared/window'

export interface IpcRendererLike {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>
  on(channel: string, listener: (event: unknown, ...args: unknown[]) => void): void
  removeListener(channel: string, listener: (event: unknown, ...args: unknown[]) => void): void
}

export interface CreateWikiApiOptions {
  getPathForFile?: (file: File) => string
}

function subscribeChannel(
  ipcRenderer: IpcRendererLike,
  endpoint: IpcEventEndpoint,
  listener: (...args: unknown[]) => void
): () => void {
  const handler = (_event: unknown, payload: unknown): void => {
    if (endpoint.hasPayload) {
      listener(payload)
    } else {
      listener()
    }
  }
  ipcRenderer.on(endpoint.channel, handler)
  return () => {
    ipcRenderer.removeListener(endpoint.channel, handler)
  }
}

function buildIpcNamespace<TNamespace extends Record<string, IpcEndpoint>>(
  ipcRenderer: IpcRendererLike,
  namespaceContract: TNamespace
): IpcNamespaceApi<TNamespace> {
  const api: Record<string, unknown> = {}
  for (const [methodName, endpoint] of Object.entries(namespaceContract)) {
    if (endpoint.kind === 'invoke') {
      api[methodName] = (...args: unknown[]) => ipcRenderer.invoke(endpoint.channel, ...args)
    } else {
      api[methodName] = (listener: (...args: unknown[]) => void) =>
        subscribeChannel(ipcRenderer, endpoint, listener)
    }
  }
  return api as IpcNamespaceApi<TNamespace>
}

function resolveWindowRoleFromSearch(search: string | undefined): WindowRole {
  if (!search) return 'main'
  return resolveWindowRole(new URLSearchParams(search).get(WINDOW_ROLE_QUERY_PARAM))
}

/**
 * Builds the type-safe window.wikiApi bridge exposed through Electron's contextBridge
 * from the declarative WIKI_IPC_CONTRACT table.
 */
export function createWikiApi(
  ipcRenderer: IpcRendererLike,
  optionsOrSearch: CreateWikiApiOptions | string = {},
  locationSearch?: string
): Required<WikiApi> {
  const options = typeof optionsOrSearch === 'string' ? {} : optionsOrSearch
  const effectiveSearch =
    typeof optionsOrSearch === 'string'
      ? optionsOrSearch
      : locationSearch ?? (typeof window !== 'undefined' ? window.location?.search : undefined)
  const windowRole = resolveWindowRoleFromSearch(effectiveSearch)

  return {
    config: buildIpcNamespace(ipcRenderer, WIKI_IPC_CONTRACT.config),
    workspace: {
      ...buildIpcNamespace(ipcRenderer, WIKI_IPC_CONTRACT.workspace),
      getPathForFile: (file) => {
        try {
          return options.getPathForFile?.(file) ?? ''
        } catch {
          return ''
        }
      }
    },
    workspaceState: buildIpcNamespace(ipcRenderer, WIKI_IPC_CONTRACT.workspaceState),
    frontmatter: buildIpcNamespace(ipcRenderer, WIKI_IPC_CONTRACT.frontmatter),
    git: buildIpcNamespace(ipcRenderer, WIKI_IPC_CONTRACT.git),
    menu: buildIpcNamespace(ipcRenderer, WIKI_IPC_CONTRACT.menu),
    buffer: buildIpcNamespace(ipcRenderer, WIKI_IPC_CONTRACT.buffer),
    window: {
      role: windowRole,
      ...buildIpcNamespace(ipcRenderer, WIKI_IPC_CONTRACT.window)
    },
    log: buildIpcNamespace(ipcRenderer, WIKI_IPC_CONTRACT.log),
    clipboard: buildIpcNamespace(ipcRenderer, WIKI_IPC_CONTRACT.clipboard),
    shell: buildIpcNamespace(ipcRenderer, WIKI_IPC_CONTRACT.shell),
    diagram: buildIpcNamespace(ipcRenderer, WIKI_IPC_CONTRACT.diagram),
    terminal: buildIpcNamespace(ipcRenderer, WIKI_IPC_CONTRACT.terminal),
    update: buildIpcNamespace(ipcRenderer, WIKI_IPC_CONTRACT.update)
  }
}
