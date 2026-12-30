import { vi } from 'vitest'
import type { DocumentBuffer } from '@shared/documentBuffer'
import type { WikiApi } from '@shared/ipc'
import type { WindowInitContext } from '@shared/window'

export function createMockDocumentBuffer(
  filePath: string,
  content: string,
  overrides: Partial<DocumentBuffer> = {}
): DocumentBuffer {
  return {
    key: `ws:${filePath}`,
    kind: 'workspace',
    contentKind: 'text',
    path: filePath,
    name: filePath.split('/').pop() ?? filePath,
    content,
    savedContent: content,
    encoding: 'utf-8',
    savedEncoding: 'utf-8',
    isDirty: false,
    version: 1,
    isSaving: false,
    ...overrides
  }
}

export interface MockWindowWikiApiOptions {
  role?: 'main' | 'auxiliary'
  windowId?: number
  initContext?: WindowInitContext
  workspaceFiles?: Record<string, string>
  diffPatch?: string
  searchSymbols?: WikiApi['workspace']['searchSymbols']
}

export function createMockWindowWikiApi(options: MockWindowWikiApiOptions = {}) {
  const role = options.role ?? 'main'
  const workspaceFiles = options.workspaceFiles ?? {}
  const buffersByKey = new Map<string, DocumentBuffer>()
  const autoSavePausedCalls: boolean[] = []

  const reopenWithEncoding = vi.fn(async (key: string, encoding: 'utf-8' | 'euc-kr') => {
    const existing = buffersByKey.get(key)
    const base = existing ?? createMockDocumentBuffer(key.replace(/^ws:/, ''), '')
    const updated: DocumentBuffer = {
      ...base,
      encoding,
      savedEncoding: encoding,
      isDirty: false,
      version: base.version + 1
    }
    buffersByKey.set(updated.key, updated)
    return updated
  })
  const saveBuffer = vi.fn(async () => ({ ok: true }))

  const wikiApi = {
    window: {
      role,
      windowId: options.windowId ?? (role === 'auxiliary' ? 2 : 1),
      getInitContext: vi.fn(
        async () =>
          options.initContext ?? {
            role,
            initialWorkspacePath: null,
            initialTabs: []
          }
      ),
      closeWindow: vi.fn(async () => undefined),
      detachTabToNewWindow: vi.fn(async () => ({ ok: true })),
      onCloseRequested: vi.fn(() => () => undefined),
      onTabDragStateChanged: vi.fn(() => () => undefined)
    },
    workspace: {
      readFile: vi.fn(async (filePath: string) => workspaceFiles[filePath] ?? ''),
      searchSymbols: options.searchSymbols ?? vi.fn(async () => [])
    },
    git: {
      diff: vi.fn(async (_rootPath: string, request: { path: string; status: 'M' }) => ({
        path: request.path,
        status: request.status,
        isBinary: false,
        isTruncated: false,
        existsInWorkspace: true,
        rawPatch:
          options.diffPatch ?? '@@ -1,1 +1,2 @@\n const a = 1\n+const b = 2\n'
      })),
      diffContents: vi.fn(async () => ({
        isBinary: false,
        isTruncated: false,
        oldContent: '',
        newContent: ''
      })),
      readBlobSnapshot: vi.fn(
        async (rootPath: string, request: { path: string; scope: unknown }) => ({
          path: request.path,
          scope: request.scope,
          isBinary: false,
          isTruncated: false,
          existsInWorkspace: true,
          encoding: 'utf-8' as const,
          content:
            workspaceFiles[`${rootPath}/${request.path}`] ??
            workspaceFiles[request.path] ??
            'const a = 1\n'
        })
      )
    },
    shell: {
      openExternalUrl: vi.fn(async () => true)
    },
    buffer: {
      openWorkspaceFile: vi.fn(async (filePath: string) => {
        const buf = createMockDocumentBuffer(filePath, workspaceFiles[filePath] ?? '')
        buffersByKey.set(buf.key, buf)
        return buf
      }),
      openConfigDocument: vi.fn(async () => createMockDocumentBuffer('config.json', '{}')),
      updateContent: vi.fn(async (key: string, content: string) => {
        const existing = buffersByKey.get(key)
        if (!existing) return null
        const updated = { ...existing, content, isDirty: content !== existing.savedContent }
        buffersByKey.set(key, updated)
        return updated
      }),
      saveBuffer,
      setEncoding: vi.fn(async () => null),
      reopenWithEncoding,
      syncWindowTabs: vi.fn(async () => undefined),
      setAutoSavePaused: vi.fn(async (paused: boolean) => {
        autoSavePausedCalls.push(paused)
      }),
      onEvent: vi.fn(() => () => undefined),
      getSnapshot: vi.fn(async () => ({ buffers: Object.fromEntries(buffersByKey.entries()) })),
      reconcileWithDisk: vi.fn(async () => ({ warnings: [] })),
      prepareDiscardPaths: vi.fn(async () => undefined),
      finishDiscardPaths: vi.fn(async () => undefined),
      clearWorkspaceBuffers: vi.fn(async () => undefined)
    }
  } as unknown as Pick<WikiApi, 'window' | 'workspace' | 'buffer' | 'git' | 'shell'>

  return { wikiApi, autoSavePausedCalls, reopenWithEncoding, saveBuffer }
}
