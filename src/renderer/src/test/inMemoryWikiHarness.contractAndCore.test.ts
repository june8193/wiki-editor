import { describe, expect, it } from 'vitest'
import type { WikiApi } from '@shared/ipc'
import { WIKI_IPC_CONTRACT } from '@shared/ipcContract'
import {
  WORKSPACE_OUTSIDE_ERROR_MESSAGE,
  hasBlockedPathSegment,
  isPathInsideRoot
} from '@shared/pathSecurity'
import { decodeTextAuto, encodeTextWithEncoding } from '@shared/textEncodingCodec'
import { IGNORED_WORKSPACE_ENTRY_NAMES } from '@shared/workspace'
import { createMultiWindowWikiHarness } from './inMemoryWikiHarness'

describe('inMemoryWikiHarness shared core & IPC contract alignment', () => {
  it('reuses shared textEncodingCodec for EUC-KR validation, lossy write, and reopen decoding', async () => {
    const harness = createMultiWindowWikiHarness(
      {},
      {
        workspaces: {
          '/workspace': {
            'korean.md': '안녕하세요'
          }
        },
        workspacesEncoding: {
          '/workspace': {
            'korean.md': 'euc-kr'
          }
        }
      }
    )

    const win = harness.createWindow()
    await win.api.workspace.open('/workspace')

    const opened = await win.api.buffer.openWorkspaceFile('/workspace/korean.md', 'korean.md')
    expect(opened.encoding).toBe('euc-kr')
    expect(opened.content).toBe('안녕하세요')

    // Unencodable emoji in EUC-KR should report unencodableChars using shared codec
    await win.api.buffer.updateContent('/workspace/korean.md', '안녕 🚀?')
    await win.api.buffer.setEncoding('/workspace/korean.md', 'euc-kr')
    const blocked = await win.api.buffer.saveBuffer('/workspace/korean.md')
    expect(blocked.ok).toBe(false)
    expect(blocked.unencodableChars).toEqual({ count: 1, samples: ['🚀'] })

    // Lossy save should persist round-tripped CP949 content on disk
    const saved = await win.api.buffer.saveBuffer('/workspace/korean.md', { allowLossy: true })
    expect(saved.ok).toBe(true)
    expect(saved.buffer?.encoding).toBe('euc-kr')
    const reopened = await win.api.buffer.reopenWithEncoding('/workspace/korean.md', 'euc-kr')
    expect(reopened?.content).toBe('안녕 ??')

    // Shared codec round-trip check
    const cp949Bytes = encodeTextWithEncoding('테스트', 'euc-kr')
    expect(decodeTextAuto(cp949Bytes)).toEqual({ content: '테스트', encoding: 'euc-kr' })
  })

  it('reuses shared pathSecurity for workspace containment and blocked segments', async () => {
    expect(isPathInsideRoot('/workspace', '/workspace/docs/a.md')).toBe(true)
    expect(isPathInsideRoot('/workspace', '/workspace/../secret.md')).toBe(false)
    expect(isPathInsideRoot('C:\\workspace', 'C:\\workspace\\..\\secret.md')).toBe(false)
    expect(hasBlockedPathSegment('.git/config', IGNORED_WORKSPACE_ENTRY_NAMES)).toBe(true)
    expect(hasBlockedPathSegment('docs/guide.md', IGNORED_WORKSPACE_ENTRY_NAMES)).toBe(false)

    const harness = createMultiWindowWikiHarness(
      {},
      {
        workspaces: {
          '/workspace': {
            'note.md': '# Hello',
            '.git/HEAD': 'ref: refs/heads/main',
            'node_modules/pkg/readme.md': '# Pkg'
          },
          '/other': {
            'secret.md': '# Secret'
          }
        }
      }
    )

    const win = harness.createWindow()
    await win.api.workspace.open('/workspace')

    const mdFiles = await win.api.workspace.listMarkdownFiles()
    expect(mdFiles.map((f) => f.relativePath)).toEqual(['note.md'])

    await expect(win.api.workspace.readFile('/other/secret.md')).rejects.toThrow(
      WORKSPACE_OUTSIDE_ERROR_MESSAGE
    )
    await expect(win.api.workspace.readFile('/workspace/../other/secret.md')).rejects.toThrow(
      WORKSPACE_OUTSIDE_ERROR_MESSAGE
    )
    await expect(
      win.api.workspace.writeFile('/other/secret.md', 'overwrite')
    ).rejects.toThrow(WORKSPACE_OUTSIDE_ERROR_MESSAGE)
  })

  it('implements every namespace and endpoint declared in WIKI_IPC_CONTRACT at compile-time and runtime', async () => {
    const harness = createMultiWindowWikiHarness()
    const win = harness.createWindow()

    const api: WikiApi = win.api
    expect(api).toBe(win.api)

    for (const [namespace, endpoints] of Object.entries(WIKI_IPC_CONTRACT)) {
      const apiNamespace = (win.api as unknown as Record<string, Record<string, unknown>>)[namespace]
      expect(apiNamespace).toBeDefined()
      for (const methodName of Object.keys(endpoints)) {
        expect(typeof apiNamespace[methodName]).toBe('function')
      }
    }

    await expect(
      win.api.log.write({ level: 'info', category: 'ipc', message: 'contract check' })
    ).resolves.toBeUndefined()
  })

  it('enforces real main IPC session, workspace-root, and protocol security guards', async () => {
    const harness = createMultiWindowWikiHarness(
      { autoSave: false },
      {
        workspaces: {
          '/workspace': {
            'note.md': '# Main'
          },
          '/other': {
            'other.md': '# Other'
          }
        }
      }
    )

    try {
      const mainWin = harness.createWindow({ role: 'main' })

      // assertActiveWorkspaceRoot blocks git calls before a workspace is opened
      await expect(mainWin.api.git.status('/workspace')).rejects.toThrow(
        '열린 워크스페이스가 없습니다.'
      )

      // terminal createSession blocks main window when no workspace is open
      await expect(mainWin.api.terminal.createSession({ cols: 80, rows: 24 })).rejects.toThrow(
        '열린 워크스페이스가 없습니다.'
      )

      await mainWin.api.workspace.open('/workspace')

      // assertActiveWorkspaceRoot blocks git calls targeting a non-active workspace root
      await expect(mainWin.api.git.status('/other')).rejects.toThrow(
        '요청한 경로가 현재 활성 워크스페이스 경로와 일치하지 않습니다.'
      )

      // shell.openExternalUrl enforces http/https allowlist via registerShellIpc
      await expect(mainWin.api.shell.openExternalUrl('file:///etc/passwd')).resolves.toBe(false)
      await expect(mainWin.api.shell.openExternalUrl('javascript:alert(1)')).resolves.toBe(false)
      await expect(mainWin.api.shell.openExternalUrl('https://example.com')).resolves.toBe(true)

      // menu.runAction enforces MainMenuAction allowlist via registerMenuIpc
      await expect(
        mainWin.api.menu.runAction('invalid-action' as Parameters<WikiApi['menu']['runAction']>[0])
      ).rejects.toThrow('지원하지 않는 메뉴 작업입니다.')

      // Attach an auxiliary window to the same session and verify requireMainSession guards
      const buf = await mainWin.api.buffer.openWorkspaceFile('/workspace/note.md', 'note.md')
      await mainWin.api.buffer.syncWindowTabs([buf.key])
      const { windowId: auxId } = await mainWin.api.window.detachTabToNewWindow({
        bufferKey: buf.key,
        mode: 'raw',
        cursor: { selectionStart: 0, selectionEnd: 0 },
        scrollTop: 0,
        splitPreviewRatio: 0.5
      })
      const auxWin = harness.getAuxiliaryWindows(mainWin.windowId).find((w) => w.windowId === auxId)!

      // requireMainSession blocks workspace.open, openInNewWindow, focusIfOpen on auxiliary windows
      await expect(auxWin.api.workspace.open('/other')).rejects.toThrow(
        'Only the main window can open a workspace'
      )
      await expect(auxWin.api.workspace.openInNewWindow('/other')).rejects.toThrow(
        'Only the main window can open a workspace'
      )
      await expect(auxWin.api.workspace.focusIfOpen('/other')).rejects.toThrow(
        'Only the main window can open a workspace'
      )

      // workspaceState main-only guard via registerWorkspaceStateIpc
      await expect(auxWin.api.workspaceState.get('/workspace')).rejects.toThrow(
        'Only the main window can access workspace state'
      )
      await expect(auxWin.api.workspaceState.save('/workspace', {})).rejects.toThrow(
        'Only the main window can access workspace state'
      )

      // terminal main-only guard via registerTerminalIpc
      await expect(auxWin.api.terminal.listProfiles()).rejects.toThrow(
        'Only the main window can access the terminal'
      )
      await expect(auxWin.api.terminal.createSession({ cols: 80, rows: 24 })).rejects.toThrow(
        'Only the main window can access the terminal'
      )
      await expect(auxWin.api.terminal.openExternalUrl('https://example.com')).rejects.toThrow(
        'Only the main window can access the terminal'
      )
    } finally {
      harness.dispose()
    }
  })
})
