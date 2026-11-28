import { TERMINAL_IPC_CHANNELS } from '@shared/ipc'
import { WIKI_IPC_CONTRACT } from '@shared/ipcContract'
import type { TerminalCreateRequest } from '@shared/terminal'
import { normalizeAllowedHttpUrl } from '@shared/urlSecurity'
import type { LogService } from '../logging/LogService'
import type { TerminalService } from '../terminal/TerminalService'
import { createIpcDispatcher, requireMainSession } from './ipcDispatcher'
import {
  type IpcMainLike,
  type IpcSessionSource,
  subscribeIpcSessions,
  type WebContentsLike
} from './ipcHelpers'

export interface TerminalIpcSession {
  terminalService: TerminalService
  getWorkspaceRoot: () => string | null
  onWorkspaceRootChanged: (listener: (rootPath: string | null) => void) => () => void
  isMainWindow: (sender: WebContentsLike | undefined) => boolean
  getMainWindowTarget: () => WebContentsLike | undefined
}

export type TerminalIpcSessionSource = IpcSessionSource<TerminalIpcSession>

export interface RegisterTerminalIpcOptions {
  ipcMain: IpcMainLike
  sessionSource: TerminalIpcSessionSource
  openExternal: (url: string) => Promise<void>
  logService?: LogService
}

/**
 * Registers terminal:* IPC handlers restricted to main windows with an open workspace,
 * forwarding PTY output/exit events exclusively to the owning main window.
 */
export function registerTerminalIpc({
  ipcMain,
  sessionSource,
  openExternal,
  logService
}: RegisterTerminalIpcOptions): () => void {
  const sendToMainTarget = (
    session: TerminalIpcSession,
    channel: string,
    payload: unknown
  ): void => {
    const target = session.getMainWindowTarget()
    if (target && !target.isDestroyed()) {
      target.send(channel, payload)
    }
  }

  const unsubscribeSessions = subscribeIpcSessions(
    sessionSource,
    (session) => session.terminalService,
    (session) => {
      const unsubData = session.terminalService.onData((event) => {
        sendToMainTarget(session, TERMINAL_IPC_CHANNELS.data, event)
      })
      const unsubExit = session.terminalService.onExit((event) => {
        sendToMainTarget(session, TERMINAL_IPC_CHANNELS.exit, event)
      })
      const unsubRootChanged = session.onWorkspaceRootChanged(() => {
        session.terminalService.closeAllSessions()
      })
      return () => {
        unsubData()
        unsubExit()
        unsubRootChanged()
      }
    }
  )

  const dispatch = createIpcDispatcher(ipcMain, {
    resolveContext: (sender) => {
      const requireMain = (): TerminalIpcSession =>
        requireMainSession(
          sender,
          (target) => sessionSource.resolveSession(target),
          'Only the main window can access the terminal'
        )
      const requireMainWorkspaceSession = (): TerminalIpcSession => {
        const session = requireMain()
        if (!session.getWorkspaceRoot()) {
          throw new Error('열린 워크스페이스가 없습니다.')
        }
        return session
      }
      return { requireMainSession: requireMain, requireMainWorkspaceSession }
    },
    logService
  })

  const removeHandlers = dispatch(WIKI_IPC_CONTRACT.terminal, {
    listProfiles: ({ requireMainSession }) => requireMainSession().terminalService.listProfiles(),
    createSession: ({ requireMainWorkspaceSession }, request) => {
      const session = requireMainWorkspaceSession()
      const payload =
        request && typeof request === 'object'
          ? (request as TerminalCreateRequest)
          : { cols: 80, rows: 24 }
      return session.terminalService.createSession(payload)
    },
    write: ({ requireMainWorkspaceSession }, sessionId, data) => {
      const session = requireMainWorkspaceSession()
      if (typeof sessionId !== 'string' || typeof data !== 'string') {
        throw new Error('Invalid terminal write arguments')
      }
      session.terminalService.write(sessionId, data)
    },
    resize: ({ requireMainWorkspaceSession }, sessionId, cols, rows) => {
      const session = requireMainWorkspaceSession()
      if (typeof sessionId !== 'string') {
        throw new Error('Invalid terminal resize arguments')
      }
      session.terminalService.resize(sessionId, Number(cols), Number(rows))
    },
    closeSession: ({ requireMainWorkspaceSession }, sessionId) => {
      const session = requireMainWorkspaceSession()
      if (typeof sessionId !== 'string') {
        throw new Error('Invalid terminal sessionId')
      }
      session.terminalService.closeSession(sessionId)
    },
    openExternalUrl: async ({ requireMainSession }, rawUrl) => {
      requireMainSession()
      const normalizedUrl = normalizeAllowedHttpUrl(rawUrl)
      if (!normalizedUrl) {
        return false
      }
      await openExternal(normalizedUrl)
      return true
    }
  })

  return () => {
    unsubscribeSessions()
    removeHandlers()
  }
}
