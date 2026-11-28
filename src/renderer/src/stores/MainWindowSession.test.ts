import { afterEach, describe, expect, it, vi } from 'vitest'
import { cloneAppConfig, DEFAULT_APP_CONFIG } from '@shared/config'
import type { DocumentBuffer } from '@shared/documentBuffer'
import type { GitStatus } from '@shared/git'
import type { WikiApi } from '@shared/ipc'
import type { WindowInitContext } from '@shared/window'
import type { WorkspaceEntry } from '@shared/workspace'
import { createEmptyPersistedWorkspaceLayout } from '@shared/workspaceState'
import { MainWindowSession } from './MainWindowSession'

function createEntry(path: string, kind: 'file' | 'directory', rootPath: string): WorkspaceEntry {
  const norm = path.replace(/\\/g, '/')
  const normRoot = rootPath.replace(/\\/g, '/')
  const name = norm.split('/').pop() ?? norm
  const relativePath = norm.startsWith(`${normRoot}/`) ? norm.slice(normRoot.length + 1) : name
  return { name, path, relativePath, kind }
}

function createGitStatus(overrides: Partial<GitStatus> = {}): GitStatus {
  return {
    isRepo: true,
    repoRoot: '/ws-alpha',
    branch: 'main',
    isDetached: false,
    isUnborn: false,
    ahead: 0,
    behind: 0,
    hasUpstream: true,
    hasConflicts: false,
    staged: [],
    unstaged: [],
    untracked: [],
    ...overrides
  }
}

interface HarnessOptions {
  initContext?: WindowInitContext
  workspaces?: Record<
    string,
    {
      entries: Record<string, WorkspaceEntry[]>
      files?: Record<string, string>
      gitStatus?: GitStatus
    }
  >
  workspaceStates?: Record<
    string,
    ReturnType<typeof createEmptyPersistedWorkspaceLayout> & { expandedDirs?: string[] }
  >
}

function createSessionHarness(options: HarnessOptions = {}) {
  const workspaces = options.workspaces ?? {}
  let activeRoot: string | null = null
  const savedWorkspaceStates = new Map<
    string,
    { expandedDirs: string[]; layout: ReturnType<typeof createEmptyPersistedWorkspaceLayout> }
  >()
  for (const [root, st] of Object.entries(options.workspaceStates ?? {})) {
    savedWorkspaceStates.set(root.toLowerCase(), {
      expandedDirs: st.expandedDirs ?? [],
      layout: {
        splitMode: st.splitMode,
        splitRatio: st.splitRatio,
        activePaneId: st.activePaneId,
        panes: st.panes
      }
    })
  }

  const autoSavePausedCalls: boolean[] = []
  const enterExplorerCalls: Array<'startup' | 'switch'> = []
  const reportedErrors: string[] = []
  const removedRecentWorkspaces: string[] = []
  const buffersByKey = new Map<string, DocumentBuffer>()
  const bufferSyncListeners = new Set<(event: unknown) => void>()
  const emitBufferSnapshot = () => {
    const snapshot = { buffers: Object.fromEntries(buffersByKey.entries()) }
    for (const listener of bufferSyncListeners) {
      listener({ type: 'state-changed', snapshot })
    }
  }

  const setAutoSavePaused = vi.fn(async (paused: boolean) => {
    autoSavePausedCalls.push(paused)
  })

  const wikiApi = {
    window: {
      role: 'main',
      windowId: 1,
      getInitContext: vi.fn(async () => options.initContext ?? { role: 'main', initialWorkspacePath: null, initialTabs: [] }),
      closeWindow: vi.fn(async () => undefined),
      detachTabToNewWindow: vi.fn(async () => ({ ok: true })),
      onCloseRequested: vi.fn(() => () => undefined),
      onTabDragStateChanged: vi.fn(() => () => undefined)
    },
    workspace: {
      selectFolder: vi.fn(async () => null),
      open: vi.fn(async (rootPath: string) => {
        if (!workspaces[rootPath]) {
          throw new Error(`Workspace not found: ${rootPath}`)
        }
        activeRoot = rootPath
        const name = rootPath.split('/').pop() ?? rootPath
        return {
          name,
          rootPath,
          entries: workspaces[rootPath].entries[rootPath] ?? []
        }
      }),
      openInNewWindow: vi.fn(async () => ({ ok: true })),
      focusIfOpen: vi.fn(async () => ({ focused: false })),
      readDir: vi.fn(async (dirPath?: string) => {
        if (!activeRoot || !workspaces[activeRoot]) return []
        return workspaces[activeRoot].entries[dirPath ?? activeRoot] ?? []
      }),
      readFile: vi.fn(async (filePath: string) => {
        const ws = activeRoot ? workspaces[activeRoot] : undefined
        const content = ws?.files?.[filePath] ?? ''
        return {
          path: filePath,
          name: filePath.split('/').pop() ?? filePath,
          content,
          encoding: 'utf-8' as const,
          isImage: false
        }
      }),
      listMarkdownFiles: vi.fn(async () => []),
      watch: vi.fn(async () => undefined),
      unwatch: vi.fn(async () => undefined),
      onChanged: vi.fn(() => () => undefined),
      createEntry: vi.fn(),
      renameEntry: vi.fn(),
      moveEntries: vi.fn(),
      deleteEntry: vi.fn()
    },
    workspaceState: {
      get: vi.fn(async (rootPath: string) => {
        const saved = savedWorkspaceStates.get(rootPath.toLowerCase())
        if (!saved) return null
        return {
          version: 1,
          expandedDirs: saved.expandedDirs,
          layout: saved.layout
        }
      }),
      save: vi.fn(async (rootPath: string, update: { expandedDirs?: string[]; layout?: ReturnType<typeof createEmptyPersistedWorkspaceLayout> }) => {
        const prev = savedWorkspaceStates.get(rootPath.toLowerCase()) ?? {
          expandedDirs: [],
          layout: createEmptyPersistedWorkspaceLayout()
        }
        savedWorkspaceStates.set(rootPath.toLowerCase(), {
          expandedDirs: update.expandedDirs ?? prev.expandedDirs,
          layout: update.layout ?? prev.layout
        })
      })
    },
    buffer: {
      openWorkspaceFile: vi.fn(async (filePath: string, explicitName?: string) => {
        const ws = activeRoot ? workspaces[activeRoot] : undefined
        const content = ws?.files?.[filePath] ?? ''
        const key = `ws:${filePath}`
        const snapshot: DocumentBuffer = {
          key,
          kind: 'workspace',
          contentKind: 'text',
          path: filePath,
          name: explicitName ?? filePath.split('/').pop() ?? filePath,
          content,
          savedContent: content,
          encoding: 'utf-8',
          savedEncoding: 'utf-8',
          isDirty: false,
          version: 1,
          isSaving: false
        }
        buffersByKey.set(key, snapshot)
        emitBufferSnapshot()
        return snapshot
      }),
      openConfigDocument: vi.fn(),
      updateContent: vi.fn(async (key: string, content: string) => {
        const existing = buffersByKey.get(key)
        if (!existing) return null
        const updated: DocumentBuffer = {
          ...existing,
          content,
          isDirty: content !== existing.savedContent || existing.encoding !== existing.savedEncoding,
          version: existing.version + 1
        }
        buffersByKey.set(key, updated)
        emitBufferSnapshot()
        return updated
      }),
      saveByKey: vi.fn(async (key: string) => {
        const existing = buffersByKey.get(key)
        if (!existing || existing.kind !== 'workspace') return { saved: true }
        const clean: DocumentBuffer = {
          ...existing,
          savedContent: existing.content,
          savedEncoding: existing.encoding,
          isDirty: false
        }
        buffersByKey.set(key, clean)
        emitBufferSnapshot()
        return { saved: true, snapshot: clean }
      }),
      setEncoding: vi.fn(),
      reopenWithEncoding: vi.fn(),
      closeWindowTabs: vi.fn(async () => undefined),
      syncWindowTabs: vi.fn(async () => undefined),
      setAutoSavePaused,
      onEvent: vi.fn((listener: (event: unknown) => void) => {
        bufferSyncListeners.add(listener)
        return () => bufferSyncListeners.delete(listener)
      }),
      getSnapshot: vi.fn(async () => ({
        buffers: Object.fromEntries(buffersByKey.entries())
      })),
      reconcileWithDisk: vi.fn(async () => ({ warnings: [] })),
      prepareDiscardPaths: vi.fn(async () => undefined),
      finishDiscardPaths: vi.fn(async () => undefined),
      clearWorkspaceBuffers: vi.fn(async () => {
        buffersByKey.clear()
      })
    },
    git: {
      status: vi.fn(async (rootPath: string) => {
        return workspaces[rootPath]?.gitStatus ?? createGitStatus({ repoRoot: rootPath })
      }),
      listBranches: vi.fn(async () => ({ current: 'main', branches: [] })),
      listStashes: vi.fn(async () => []),
      log: vi.fn(async () => ({ commits: [], hasMore: false })),
      diff: vi.fn(async () => ({ patch: '', isBinary: false })),
      readBlobSnapshot: vi.fn(async () => null),
      stageFile: vi.fn(async () => undefined),
      stageAll: vi.fn(async () => undefined),
      unstageFile: vi.fn(async () => undefined),
      unstageAll: vi.fn(async () => undefined),
      discardFile: vi.fn(async () => undefined),
      discardAll: vi.fn(async () => undefined),
      commit: vi.fn(async () => undefined),
      checkoutBranch: vi.fn(async () => undefined),
      pull: vi.fn(async () => undefined),
      push: vi.fn(async () => undefined),
      fetch: vi.fn(async () => undefined),
      sync: vi.fn(async () => undefined),
      init: vi.fn(async () => undefined),
      stashCreate: vi.fn(async () => undefined),
      stashApply: vi.fn(async () => undefined),
      stashPop: vi.fn(async () => undefined),
      stashDrop: vi.fn(async () => undefined),
      stashClear: vi.fn(async () => undefined),
      commitDetail: vi.fn(async () => null),
      stashDetail: vi.fn(async () => null)
    }
  } as unknown as WikiApi

  const confirm = {
    confirmAction: vi.fn(async () => true),
    confirmUnsavedChanges: vi.fn(async () => true),
    confirmCloseDirtyTab: vi.fn(),
    isDialogOpen: vi.fn(() => false)
  }

  const session = new MainWindowSession({
    wikiApi,
    confirm,
    ui: {
      reportError: (message) => {
        if (message) reportedErrors.push(message)
      },
      removeRecentWorkspace: (workspacePath) => {
        removedRecentWorkspaces.push(workspacePath)
      },
      onEnterExplorerView: (reason) => {
        enterExplorerCalls.push(reason)
      }
    },
    debounceMs: 20
  })

  return {
    session,
    wikiApi,
    confirm,
    autoSavePausedCalls,
    enterExplorerCalls,
    reportedErrors,
    removedRecentWorkspaces,
    savedWorkspaceStates
  }
}

describe('MainWindowSession', () => {
  const sessions: MainWindowSession[] = []

  afterEach(() => {
    while (sessions.length > 0) {
      sessions.pop()?.dispose()
    }
  })

  it('restores initial workspace, tree, editor layout, git context, and explorer view on startup', async () => {
    const rootAlpha = '/ws-alpha'
    const docPath = '/ws-alpha/note.md'
    const persistedLayout = createEmptyPersistedWorkspaceLayout()
    persistedLayout.panes.primary.tabs = [
      {
        path: docPath,
        mode: 'raw',
        cursor: { selectionStart: 0, selectionEnd: 0 },
        scrollTop: 0,
        splitPreviewRatio: 0.5
      }
    ]
    persistedLayout.panes.primary.activeTabPath = docPath

    const harness = createSessionHarness({
      initContext: {
        role: 'main',
        initialWorkspacePath: rootAlpha,
        initialTabs: []
      },
      workspaces: {
        [rootAlpha]: {
          entries: {
            [rootAlpha]: [createEntry(docPath, 'file', rootAlpha)]
          },
          files: {
            [docPath]: '# Alpha'
          },
          gitStatus: createGitStatus({
            repoRoot: rootAlpha,
            unstaged: [{ path: 'docs/guide.md', status: 'M' }]
          })
        }
      },
      workspaceStates: {
        [rootAlpha]: {
          ...persistedLayout,
          expandedDirs: []
        }
      }
    })
    sessions.push(harness.session)

    const stop = harness.session.start()
    const config = cloneAppConfig(DEFAULT_APP_CONFIG)
    harness.session.handleInitialConfigLoaded(config)

    await vi.waitFor(() => {
      expect(harness.session.tree.getSnapshot().workspace?.rootPath).toBe(rootAlpha)
      expect(harness.session.git.getSnapshot().panelState.workspaceRootPath).toBe(rootAlpha)
      expect(harness.session.editorStores.tabStore.getSnapshot().panes.primary.tabs).toHaveLength(1)
      expect(harness.enterExplorerCalls).toEqual(['startup'])
    })

    stop()
  })

  it('switches workspaces cleanly, updating tree, git root, and resetting navigation history', async () => {
    const rootAlpha = '/ws-alpha'
    const rootBeta = '/ws-beta'
    const alphaDoc = '/ws-alpha/alpha.md'
    const betaDoc = '/ws-beta/beta.md'

    const harness = createSessionHarness({
      initContext: {
        role: 'main',
        initialWorkspacePath: rootAlpha,
        initialTabs: []
      },
      workspaces: {
        [rootAlpha]: {
          entries: { [rootAlpha]: [createEntry(alphaDoc, 'file', rootAlpha)] },
          files: { [alphaDoc]: '# Alpha' },
          gitStatus: createGitStatus({
            repoRoot: rootAlpha,
            unstaged: [{ path: 'docs/guide.md', status: 'M' }]
          })
        },
        [rootBeta]: {
          entries: { [rootBeta]: [createEntry(betaDoc, 'file', rootBeta)] },
          files: { [betaDoc]: '# Beta' },
          gitStatus: createGitStatus({ repoRoot: rootBeta })
        }
      }
    })
    sessions.push(harness.session)

    const stop = harness.session.start()
    harness.session.handleInitialConfigLoaded(cloneAppConfig(DEFAULT_APP_CONFIG))

    await vi.waitFor(() => {
      expect(harness.session.tree.getSnapshot().workspace?.rootPath).toBe(rootAlpha)
      expect(harness.enterExplorerCalls).toEqual(['startup'])
    })
    await new Promise((resolve) => setTimeout(resolve, 0))

    await harness.session.editorStores.syncClient.openWorkspaceFile(alphaDoc)
    harness.session.editorStores.syncClient.updateBufferContent(`ws:${alphaDoc}`, '# Alpha edited')
    expect(harness.session.editorStores.syncClient.getDirtyWorkspaceSummary()).toBe('alpha.md')

    // First attempt: user cancels unsaved changes confirm -> stays on alpha
    harness.confirm.confirmUnsavedChanges.mockResolvedValueOnce(false)
    await harness.session.workspaceLifecycle.switchWorkspace(rootBeta)
    expect(harness.confirm.confirmUnsavedChanges).toHaveBeenCalledTimes(1)
    expect(harness.session.tree.getSnapshot().workspace?.rootPath).toBe(rootAlpha)
    expect(harness.session.git.getSnapshot().panelState.workspaceRootPath).toBe(rootAlpha)

    // Second attempt: user confirms save -> saves dirty buffer, switches to beta, updates git & navigation
    harness.confirm.confirmUnsavedChanges.mockResolvedValueOnce(true)
    await harness.session.workspaceLifecycle.switchWorkspace(rootBeta)

    await vi.waitFor(() => {
      expect(harness.session.tree.getSnapshot().workspace?.rootPath).toBe(rootBeta)
      expect(harness.session.git.getSnapshot().panelState.workspaceRootPath).toBe(rootBeta)
    })

    expect(harness.session.editorStores.navigation.getSnapshot().historyByPane.primary.canGoBack).toBe(false)
    expect(harness.session.editorStores.navigation.getSnapshot().historyByPane.primary.canGoForward).toBe(false)
    expect(harness.enterExplorerCalls).toContain('switch')

    stop()
  })

  it('pauses auto-save while a Git mutation or modal dialog is active and resumes afterward', async () => {
    const rootAlpha = '/ws-alpha'
    let resolveStageAll!: (status: GitStatus) => void
    const stageAllPromise = new Promise<GitStatus>((resolve) => {
      resolveStageAll = resolve
    })

    const harness = createSessionHarness({
      initContext: {
        role: 'main',
        initialWorkspacePath: rootAlpha,
        initialTabs: []
      },
      workspaces: {
        [rootAlpha]: {
          entries: { [rootAlpha]: [] },
          gitStatus: createGitStatus({
            repoRoot: rootAlpha,
            unstaged: [{ path: 'note.md', status: 'M' }]
          })
        }
      }
    })
    sessions.push(harness.session)
    vi.mocked(harness.wikiApi.git.stageAll).mockReturnValueOnce(stageAllPromise)

    const stop = harness.session.start()
    harness.session.handleInitialConfigLoaded(cloneAppConfig(DEFAULT_APP_CONFIG))

    await vi.waitFor(() => {
      expect(harness.session.git.getSnapshot().panelState.workspaceRootPath).toBe(rootAlpha)
    })

    expect(harness.session.getSnapshot().isAutoSavePaused).toBe(false)

    const stagePromise = harness.session.git.actions.stageAll()
    await vi.waitFor(() => {
      expect(harness.session.getSnapshot().isAutoSavePaused).toBe(true)
      expect(harness.autoSavePausedCalls).toContain(true)
    })

    resolveStageAll(createGitStatus({ repoRoot: rootAlpha }))
    await stagePromise

    await vi.waitFor(() => {
      expect(harness.session.getSnapshot().isAutoSavePaused).toBe(false)
    })

    harness.session.setFrameDialogOpen(true)
    expect(harness.session.getSnapshot().isAutoSavePaused).toBe(true)
    harness.session.setFrameDialogOpen(false)
    expect(harness.session.getSnapshot().isAutoSavePaused).toBe(false)

    stop()
  })

  it('flushes latest tree expandedDirs and editor layout before close approval and cleans up on dispose', async () => {
    const rootAlpha = '/ws-alpha'
    const dirPath = '/ws-alpha/docs'
    const docPath = '/ws-alpha/docs/guide.md'

    const harness = createSessionHarness({
      initContext: {
        role: 'main',
        initialWorkspacePath: rootAlpha,
        initialTabs: []
      },
      workspaces: {
        [rootAlpha]: {
          entries: {
            [rootAlpha]: [createEntry(dirPath, 'directory', rootAlpha)],
            [dirPath]: [createEntry(docPath, 'file', rootAlpha)]
          },
          files: {
            [docPath]: '# Guide'
          },
          gitStatus: createGitStatus({
            repoRoot: rootAlpha,
            unstaged: [{ path: 'docs/guide.md', status: 'M' }]
          })
        }
      }
    })
    sessions.push(harness.session)

    const stop = harness.session.start()
    harness.session.handleInitialConfigLoaded(cloneAppConfig(DEFAULT_APP_CONFIG))

    await vi.waitFor(() => {
      expect(harness.session.tree.getSnapshot().workspace?.rootPath).toBe(rootAlpha)
      expect(harness.enterExplorerCalls).toEqual(['startup'])
    })
    await new Promise((resolve) => setTimeout(resolve, 0))

    await harness.session.tree.ensureExpanded(dirPath)
    await harness.session.editorStores.syncClient.openWorkspaceFile(docPath)

    harness.session.git.actions.openStashDialog('all')
    expect(harness.session.git.getSnapshot().panelState.stashDialogScope).toBe('all')

    harness.session.closeGuard.onBeforeShowDialog()
    expect(harness.session.git.getSnapshot().panelState.stashDialogScope).toBeNull()

    await harness.session.closeGuard.onBeforeApproveClose()
    const saved = harness.savedWorkspaceStates.get(rootAlpha.toLowerCase())
    expect(saved).toBeDefined()
    expect(saved?.expandedDirs).toContain(dirPath)
    expect(saved?.layout.panes.primary.tabs.map((tab) => tab.path)).toContain(docPath)

    stop()
    expect(harness.wikiApi.workspace.unwatch).toHaveBeenCalled()
  })
})
