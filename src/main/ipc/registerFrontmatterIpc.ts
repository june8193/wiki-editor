import { FRONTMATTER_IPC_CHANNELS } from '@shared/ipc'
import { WIKI_IPC_CONTRACT } from '@shared/ipcContract'
import type { WorkspaceQueryAndSchemaHub } from '@shared/workspaceQueryAndSchema'
import type { LogService } from '../logging/LogService'
import { createIpcDispatcher, requireSession } from './ipcDispatcher'
import {
  broadcastIpcEvent,
  type IpcMainLike,
  type IpcSessionSource,
  subscribeIpcSessions,
  type WebContentsLike
} from './ipcHelpers'

export interface FrontmatterIpcSession {
  queryAndSchemaHub: WorkspaceQueryAndSchemaHub
  getTargets: () => WebContentsLike[]
}

export type FrontmatterIpcSessionSource = IpcSessionSource<FrontmatterIpcSession>

export interface RegisterFrontmatterIpcOptions {
  ipcMain: IpcMainLike
  sessionSource: FrontmatterIpcSessionSource
  logService?: LogService
}

/**
 * Registers frontmatter:* IPC handlers scoped strictly to the caller's workspace session
 * and broadcasts schema change events to all live renderer windows in that session.
 */
export function registerFrontmatterIpc({
  ipcMain,
  sessionSource,
  logService
}: RegisterFrontmatterIpcOptions): () => void {
  const unsubscribeSessions = subscribeIpcSessions(
    sessionSource,
    (session) => session.queryAndSchemaHub,
    (session) =>
      session.queryAndSchemaHub.onSchemaChanged((result) => {
        broadcastIpcEvent(session.getTargets, FRONTMATTER_IPC_CHANNELS.schemaChanged, result)
      })
  )

  const dispatch = createIpcDispatcher(ipcMain, {
    resolveContext: (sender) =>
      requireSession(sender, (target) => sessionSource.resolveSession(target)),
    logService
  })

  const removeHandlers = dispatch(WIKI_IPC_CONTRACT.frontmatter, {
    getSchema: (session) => session.queryAndSchemaHub.getSchema(),
    createDefaultSchema: (session) => session.queryAndSchemaHub.createDefaultSchema(),
    saveSchema: (session, schema) => session.queryAndSchemaHub.saveSchema(schema),
    getFieldValues: (session, fieldKeys) => {
      const normalizedKeys = Array.isArray(fieldKeys)
        ? fieldKeys.filter((item): item is string => typeof item === 'string')
        : undefined
      return session.queryAndSchemaHub.collectFieldValues(normalizedKeys)
    }
  })

  return () => {
    unsubscribeSessions()
    removeHandlers()
  }
}
