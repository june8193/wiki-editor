import { describe, expect, it } from 'vitest'
import { DEFAULT_APP_CONFIG } from '@shared/config'
import type { GitStatus } from '@shared/git'
import { CONFIG_IPC_CHANNELS } from '@shared/ipc'
import { WIKI_IPC_CONTRACT } from '@shared/ipcContract'
import { createWikiApi, type IpcRendererLike } from '../../preload/wikiApi'
import {
  assertActiveWorkspaceRoot,
  createIpcDispatcher,
  createWorkspaceRootContextResolver,
  registerContractIpc,
  requireSession
} from './ipcDispatcher'
import type { IpcMainLike, WebContentsLike } from './ipcHelpers'

function createMultiWindowIpcBus(): {
  ipcMain: IpcMainLike
  createRendererFor: (sender: WebContentsLike) => IpcRendererLike
  registeredChannels: () => string[]
} {
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>()

  return {
    ipcMain: {
      handle(channel, listener) {
        handlers.set(channel, listener)
      },
      removeHandler(channel) {
        handlers.delete(channel)
      }
    },
    registeredChannels: () => Array.from(handlers.keys()),
    createRendererFor(sender) {
      return {
        async invoke(channel, ...args) {
          const handler = handlers.get(channel)
          if (!handler) {
            throw new Error(`No handler registered for ${channel}`)
          }
          return handler({ sender }, ...args)
        },
        on() {},
        removeListener() {}
      }
    }
  }
}

function createFakeWebContents(): WebContentsLike {
  return {
    isDestroyed: () => false,
    send: () => {}
  }
}

function fakeGitStatus(branch: string): GitStatus {
  return {
    isRepo: true,
    repoRoot: branch,
    branch,
    isDetached: false,
    isUnborn: false,
    ahead: 0,
    behind: 0,
    hasUpstream: false,
    hasConflicts: false,
    staged: [],
    unstaged: [],
    untracked: []
  }
}

describe('Declarative IPC contract, preload bridge & generic main dispatcher seam', () => {
  it('dispatches contract invoke endpoints end-to-end from preload api and skips event endpoints', async () => {
    const bus = createMultiWindowIpcBus()
    const dispose = registerContractIpc(bus.ipcMain, WIKI_IPC_CONTRACT.shell, {
      openExternalUrl: async (_ctx, rawUrl) => rawUrl.startsWith('https://')
    })

    const disposeConfig = registerContractIpc(bus.ipcMain, WIKI_IPC_CONTRACT.config, {
      get: () => DEFAULT_APP_CONFIG,
      update: (_ctx, patch) => ({ ...DEFAULT_APP_CONFIG, ...patch }),
      getConfigPath: () => '/tmp/config.json',
      readRaw: () => '{}',
      saveRaw: () => ({ ...DEFAULT_APP_CONFIG, theme: 'dark' }),
      toggleFavoriteWorkspace: () => DEFAULT_APP_CONFIG,
      removeFavoriteWorkspace: () => DEFAULT_APP_CONFIG
    })

    const api = createWikiApi(bus.createRendererFor(createFakeWebContents()))
    expect(await api.shell.openExternalUrl('https://example.com')).toBe(true)
    expect(await api.shell.openExternalUrl('file:///etc/passwd')).toBe(false)
    expect(await api.config.getConfigPath()).toBe('/tmp/config.json')
    expect((await api.config.update({ theme: 'dark' })).theme).toBe('dark')
    expect(bus.registeredChannels()).not.toContain(CONFIG_IPC_CHANNELS.changed)

    dispose()
    disposeConfig()

    await expect(api.shell.openExternalUrl('https://example.com')).rejects.toThrow(
      'No handler registered'
    )
  })

  it('enforces sender session isolation and active workspace root verification across windows', async () => {
    const bus = createMultiWindowIpcBus()
    const senderA = createFakeWebContents()
    const senderB = createFakeWebContents()
    const unknownSender = createFakeWebContents()

    const sessions = new Map<WebContentsLike, { rootPath: string | null }>([
      [senderA, { rootPath: 'C:\\wiki-a' }],
      [senderB, { rootPath: 'C:\\wiki-b' }]
    ])

    const dispatchFrontmatter = createIpcDispatcher(bus.ipcMain, {
      resolveContext: (sender) =>
        requireSession(sender, (target) => (target ? sessions.get(target) : undefined))
    })

    const dispose = dispatchFrontmatter(WIKI_IPC_CONTRACT.frontmatter, {
      getSchema: (session) => ({
        exists: true,
        path: `${session.rootPath}\\.wiki-editor\\frontmatter.json`,
        schema: { version: 1, fields: [] }
      }),
      createDefaultSchema: (session) => ({
        exists: true,
        path: `${session.rootPath}\\.wiki-editor\\frontmatter.json`,
        schema: { version: 1, fields: [] }
      }),
      saveSchema: (session, schema) => ({
        exists: true,
        path: `${session.rootPath}\\.wiki-editor\\frontmatter.json`,
        schema
      }),
      getFieldValues: () => ({ valuesByField: {} })
    })

    const dispatchGit = createIpcDispatcher(bus.ipcMain, {
      resolveContext: createWorkspaceRootContextResolver((sender) => {
        const session = sender ? sessions.get(sender) : undefined
        return session ? { getWorkspaceRoot: () => session.rootPath } : undefined
      })
    })

    const disposeGit = dispatchGit(WIKI_IPC_CONTRACT.git, {
      status: ({ rootPath }) => fakeGitStatus(rootPath),
      init: ({ rootPath }) => fakeGitStatus(rootPath),
      stage: ({ rootPath }) => fakeGitStatus(rootPath),
      stageAll: ({ rootPath }) => fakeGitStatus(rootPath),
      unstage: ({ rootPath }) => fakeGitStatus(rootPath),
      unstageAll: ({ rootPath }) => fakeGitStatus(rootPath),
      discard: ({ rootPath }) => fakeGitStatus(rootPath),
      discardAll: ({ rootPath }) => fakeGitStatus(rootPath),
      commit: ({ rootPath }) => fakeGitStatus(rootPath),
      branches: () => ({ current: 'main', isDetached: false, branches: [] }),
      checkout: ({ rootPath }) => fakeGitStatus(rootPath),
      pull: ({ rootPath }) => fakeGitStatus(rootPath),
      push: ({ rootPath }) => fakeGitStatus(rootPath),
      fetch: ({ rootPath }) => fakeGitStatus(rootPath),
      autoFetch: ({ rootPath }) => ({ status: fakeGitStatus(rootPath) }),
      sync: ({ rootPath }) => ({
        status: fakeGitStatus(rootPath),
        pulled: false,
        pushed: false,
        summary: ''
      }),
      log: () => ({ commits: [], hasMore: false }),
      commitDetail: () => ({
        hash: 'abc',
        shortHash: 'abc',
        parents: [],
        subject: 'init',
        body: '',
        authorName: 'a',
        authorEmail: 'a@example.com',
        committedAt: '2026-01-01',
        files: []
      }),
      diff: () => ({
        path: 'a.md',
        status: 'M',
        existsInWorkspace: true,
        isBinary: false,
        isTruncated: false,
        rawPatch: '',
        hunks: []
      }),
      diffContents: () => ({
        oldContent: 'old',
        newContent: 'new',
        oldLabel: 'HEAD',
        newLabel: 'Working Tree',
        isBinary: false,
        isTruncated: false
      }),
      readBlobSnapshot: () => ({
        found: false,
        path: 'a.md',
        scope: { kind: 'git-ref', ref: 'HEAD', displayRef: 'HEAD' },
        existsInWorkspace: false,
        content: '',
        encoding: 'utf-8',
        isBinary: false,
        isTruncated: false
      }),
      compareRefs: () => ({
        currentBranch: 'main',
        defaultBaseRef: 'main',
        currentRef: 'HEAD',
        worktrees: [],
        localBranches: [],
        remoteBranches: []
      }),
      compareSummary: () => ({
        baseRef: 'main',
        compareRef: 'HEAD',
        mode: 'three-dot',
        mergeBaseHash: 'abc',
        files: [],
        commits: [],
        totalAdditions: 0,
        totalDeletions: 0
      }),
      stashList: () => [],
      stashDetail: () => ({
        hash: 's1',
        ref: 'stash@{0}',
        branch: 'main',
        message: 'wip',
        createdAt: '2026-01-01',
        files: []
      }),
      stashCreate: ({ rootPath }) => fakeGitStatus(rootPath),
      stashApply: ({ rootPath }) => fakeGitStatus(rootPath),
      stashPop: ({ rootPath }) => fakeGitStatus(rootPath),
      stashDrop: () => [],
      stashClear: () => []
    })

    const apiA = createWikiApi(bus.createRendererFor(senderA))
    const apiB = createWikiApi(bus.createRendererFor(senderB))
    const apiUnknown = createWikiApi(bus.createRendererFor(unknownSender))

    expect((await apiA.frontmatter.getSchema()).path).toBe(
      'C:\\wiki-a\\.wiki-editor\\frontmatter.json'
    )
    expect((await apiB.frontmatter.getSchema()).path).toBe(
      'C:\\wiki-b\\.wiki-editor\\frontmatter.json'
    )
    await expect(apiUnknown.frontmatter.getSchema()).rejects.toThrow('열린 워크스페이스가 없습니다.')

    // Session A can query its own workspace (even with slash/case normalization)
    expect((await apiA.git.status('c:/wiki-a/')).branch).toBe('C:\\wiki-a')
    // Session A cannot query Session B's workspace
    await expect(apiA.git.status('C:\\wiki-b')).rejects.toThrow(
      '요청한 경로가 현재 활성 워크스페이스 경로와 일치하지 않습니다.'
    )
    // Unknown sender cannot query any workspace
    await expect(apiUnknown.git.status('C:\\wiki-a')).rejects.toThrow('열린 워크스페이스가 없습니다.')

    dispose()
    disposeGit()
  })

  it('validates active workspace root directly via assertActiveWorkspaceRoot', () => {
    expect(() => assertActiveWorkspaceRoot(undefined, 'C:\\wiki')).toThrow(
      '열린 워크스페이스가 없습니다.'
    )
    expect(() =>
      assertActiveWorkspaceRoot({ getWorkspaceRoot: () => null }, 'C:\\wiki')
    ).toThrow('열린 워크스페이스가 없습니다.')
    expect(() =>
      assertActiveWorkspaceRoot({ getWorkspaceRoot: () => 'C:\\wiki' }, '   ')
    ).toThrow('요청한 경로가 현재 활성 워크스페이스 경로와 일치하지 않습니다.')
    expect(assertActiveWorkspaceRoot({ getWorkspaceRoot: () => 'C:\\wiki' }, 'c:/wiki/')).toBe(
      'C:\\wiki'
    )
  })
})
