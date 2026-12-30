import { describe, expect, it, vi } from 'vitest'
import { createMockWindowWikiApi } from '../test/windowSessionTestHelpers'
import { CoreWindowSession } from './CoreWindowSession'

describe('CoreWindowSession', () => {
  it('connects EditorWorkspaceStores, VirtualTabRuntime, and PaneNavigationCoordinator directly in-process without setRuntimeContext', async () => {
    const { wikiApi } = createMockWindowWikiApi({
      initContext: {
        role: 'main',
        initialWorkspacePath: 'C:/wiki',
        initialTabs: []
      },
      workspaceFiles: {
        'C:/wiki/src/caller.ts': 'import { greet } from "./defs"\ngreet()\n',
        'C:/wiki/src/defs.ts': 'export function greet() {\n  return refOnly()\n}\n'
      },
      diffPatch: '@@ -1,1 +1,2 @@\n import { greet } from "./defs"\n+greet()\n',
      searchSymbols: vi.fn(async ({ symbolName }) => {
        if (symbolName === 'greet') {
          return [
            {
              path: 'src/defs.ts',
              lineNumber: 1,
              columnStart: 16,
              columnEnd: 21,
              lineText: 'export function greet() {',
              kind: 'definition' as const,
              symbolKind: 'function' as const,
              symbolName: 'greet'
            },
            {
              path: 'src/caller.ts',
              lineNumber: 2,
              columnStart: 0,
              columnEnd: 5,
              lineText: 'greet()',
              kind: 'reference' as const,
              symbolKind: 'unknown' as const,
              symbolName: 'greet'
            }
          ]
        }
        if (symbolName === 'refOnly') {
          return [
            {
              path: 'src/defs.ts',
              lineNumber: 2,
              columnStart: 9,
              columnEnd: 16,
              lineText: '  return refOnly()',
              kind: 'reference' as const,
              symbolKind: 'unknown' as const,
              symbolName: 'refOnly'
            }
          ]
        }
        return []
      })
    })
    let workspaceRootPath: string | null = 'C:/wiki'
    const getActiveDiffChangedFiles = vi.fn(() => new Set(['src/defs.ts']))
    const onConfirmAction = vi.fn(async () => false)

    const core = new CoreWindowSession({
      wikiApi,
      getWorkspaceRootPath: () => workspaceRootPath,
      getActiveDiffChangedFiles,
      onError: vi.fn(),
      onConfirmCloseDirtyTab: vi.fn(),
      onConfirmAction
    })

    const stop = core.start()
    try {
      core.virtualTabs.setWorkspaceContext('C:/wiki', 'C:/wiki')

      const diffTab = core.editorStores.tabStore.openDiffTab(
        {
          kind: 'commit',
          commitHash: 'abc1234',
          shortHash: 'abc1234',
          path: 'src/caller.ts',
          status: 'M'
        },
        { paneId: 'primary', workspaceRootPath: 'C:/wiki' }
      )

      // VirtualTabRuntime hydrates the diff tab automatically
      await vi.waitFor(() => {
        expect(Object.keys(core.virtualTabs.getSnapshot().diffTabsByKey)).toHaveLength(1)
      })

      // PaneNavigationCoordinator reads active diff changed files and hydrated VirtualTabRuntime directly
      const scope = core.editorStores.navigation.resolveActivePaletteScope()
      expect(getActiveDiffChangedFiles).toHaveBeenCalled()
      expect(scope.changedFilePaths?.has('src/defs.ts')).toBe(true)
      expect(scope.isInCurrentDiffHunk?.('src/caller.ts', 2)).toBe(true)

      // Ctrl+Click definition outside hunk opens snapshot tab directly via tabStore
      core.editorStores.navigation.handleSymbolNavigate('primary', diffTab.id, {
        symbolName: 'greet',
        lineNumber: 2,
        columnStart: 0,
        columnEnd: 5,
        side: 'new',
        clientX: 10,
        clientY: 20,
        shiftKey: false
      })
      await vi.waitFor(() => {
        expect(core.editorStores.tabStore.getActiveTab('primary')?.kind).toBe('snapshot')
      })

      // Fallback to references increments referencesRevealSeq directly in snapshot
      const beforeSeq = core.editorStores.navigation.getSnapshot().referencesRevealSeq
      const snapTab = core.editorStores.tabStore.getActiveTab('primary')!
      core.editorStores.navigation.handleSymbolNavigate('primary', snapTab.id, {
        symbolName: 'refOnly',
        lineNumber: 1,
        columnStart: 0,
        columnEnd: 7,
        clientX: 10,
        clientY: 20,
        shiftKey: false
      })
      await vi.waitFor(() => {
        expect(core.editorStores.navigation.getSnapshot().referencesState.status).toBe('loaded')
      })
      expect(core.editorStores.navigation.getSnapshot().referencesRevealSeq).toBe(beforeSeq + 1)

      // Changing workspace root is reflected dynamically without setRuntimeContext
      workspaceRootPath = null
      core.editorStores.tabStore.openTab('ws:other', { paneId: 'primary', mode: 'raw' })
      expect(core.editorStores.navigation.resolveActivePaletteScope().workspaceRootPath).toBeNull()
    } finally {
      stop()
    }
  })
})
