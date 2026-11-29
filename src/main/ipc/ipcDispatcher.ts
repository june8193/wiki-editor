import type { IpcEndpoint, IpcInvokeEndpoint } from '@shared/ipcContract'
import { isSameWorkspacePath } from '@shared/workspace'
import type { LogService } from '../logging/LogService'
import {
  type IpcHandlerTuple,
  type IpcMainLike,
  registerIpcHandlers,
  resolveSenderWebContents,
  type WebContentsLike
} from './ipcHelpers'

export type IpcInvokeKeys<TContract extends Record<string, IpcEndpoint>> = {
  [K in keyof TContract]: TContract[K] extends IpcInvokeEndpoint ? K : never
}[keyof TContract]

export type IpcContractHandlers<
  TContract extends Record<string, IpcEndpoint>,
  TContext = WebContentsLike | undefined
> = {
  [K in IpcInvokeKeys<TContract>]: TContract[K] extends IpcInvokeEndpoint<
    string,
    infer TArgs,
    infer TResult
  >
    ? (context: TContext, ...args: TArgs) => TResult | Promise<TResult>
    : never
}

export interface CreateIpcDispatcherOptions<TContext> {
  resolveContext: (sender: WebContentsLike | undefined, args: unknown[]) => TContext
  logService?: LogService
}

export interface RegisterContractIpcOptions {
  logService?: LogService
}

export interface WorkspaceRootProvider {
  getWorkspaceRoot(): string | null
}

export interface WorkspaceRootContext {
  sender: WebContentsLike | undefined
  rootPath: string
}

/**
 * Resolves the owning session for a sender WebContents, throwing if no active session exists.
 */
export function requireSession<TSession, TWebContents extends WebContentsLike = WebContentsLike>(
  sender: TWebContents | undefined,
  resolveSession: (sender: TWebContents | undefined) => TSession | undefined,
  errorMessage = '열린 워크스페이스가 없습니다.'
): TSession {
  const session = resolveSession(sender)
  if (!session) {
    throw new Error(errorMessage)
  }
  return session
}

/**
 * Resolves the owning session for a sender WebContents and enforces that the sender is a main window.
 */
export function requireMainSession<
  TSession extends { isMainWindow: (sender: TWebContents | undefined) => boolean },
  TWebContents extends WebContentsLike = WebContentsLike
>(
  sender: TWebContents | undefined,
  resolveSession: (sender: TWebContents | undefined) => TSession | undefined,
  errorMessage: string
): TSession {
  const session = resolveSession(sender)
  if (!session || !session.isMainWindow(sender)) {
    throw new Error(errorMessage)
  }
  return session
}

/**
 * Verifies that a workspacePath argument matches the sender session's currently active workspace root.
 */
export function assertActiveWorkspaceRoot(
  workspaceService: WorkspaceRootProvider | undefined,
  workspacePath: unknown
): string {
  const activeRoot = workspaceService?.getWorkspaceRoot()
  if (!activeRoot) {
    throw new Error('열린 워크스페이스가 없습니다.')
  }
  if (
    typeof workspacePath !== 'string' ||
    !workspacePath.trim() ||
    !isSameWorkspacePath(activeRoot, workspacePath)
  ) {
    throw new Error('요청한 경로가 현재 활성 워크스페이스 경로와 일치하지 않습니다.')
  }
  return activeRoot
}

/**
 * Creates a context resolver for workspace-scoped IPC namespaces whose first argument is workspacePath.
 */
export function createWorkspaceRootContextResolver(
  resolveWorkspaceService: (sender: WebContentsLike | undefined) => WorkspaceRootProvider | undefined
): (sender: WebContentsLike | undefined, args: unknown[]) => WorkspaceRootContext {
  return (sender, args) => ({
    sender,
    rootPath: assertActiveWorkspaceRoot(resolveWorkspaceService(sender), args[0])
  })
}

/**
 * Creates a typed IPC dispatcher that resolves sender context (such as session or validated workspace root)
 * before invoking any declarative WIKI_IPC_CONTRACT namespace handler.
 */
export function createIpcDispatcher<TContext>(
  ipcMain: IpcMainLike,
  options: CreateIpcDispatcherOptions<TContext>
) {
  return <TContract extends Record<string, IpcEndpoint>>(
    contract: TContract,
    handlers: IpcContractHandlers<TContract, TContext>
  ): (() => void) => {
    const tuples: IpcHandlerTuple[] = []
    const handlerMap = handlers as Record<
      string,
      (context: TContext, ...args: unknown[]) => unknown
    >

    for (const [methodName, endpoint] of Object.entries(contract)) {
      if (endpoint.kind !== 'invoke') {
        continue
      }
      const handler = handlerMap[methodName]
      tuples.push([
        endpoint.channel,
        (event, ...args) => {
          const sender = resolveSenderWebContents(event)
          const context = options.resolveContext(sender, args)
          return handler(context, ...args)
        }
      ])
    }

    return registerIpcHandlers(ipcMain, tuples, { logService: options.logService })
  }
}

/**
 * Registers all invoke endpoints of a declarative WIKI_IPC_CONTRACT namespace onto ipcMain
 * with sender WebContents passed as context and optional audit logging.
 */
export function registerContractIpc<TContract extends Record<string, IpcEndpoint>>(
  ipcMain: IpcMainLike,
  contract: TContract,
  handlers: IpcContractHandlers<TContract, WebContentsLike | undefined>,
  options: RegisterContractIpcOptions = {}
): () => void {
  return createIpcDispatcher(ipcMain, {
    resolveContext: (sender) => sender,
    logService: options.logService
  })(contract, handlers)
}
