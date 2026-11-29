import { WIKI_IPC_CONTRACT } from '@shared/ipcContract'
import type { LogService } from '../logging/LogService'
import type { WorkspaceStateService } from '../workspace/WorkspaceStateService'
import { createIpcDispatcher } from './ipcDispatcher'
import type { IpcMainLike, WebContentsLike } from './ipcHelpers'

export interface RegisterWorkspaceStateIpcOptions {
  ipcMain: IpcMainLike
  workspaceStateService: WorkspaceStateService
  isMainWindowSender?: (sender: WebContentsLike | undefined) => boolean
  logService?: LogService
}

/**
 * Registers workspace-state:* IPC handlers restricted to the main window.
 */
export function registerWorkspaceStateIpc({
  ipcMain,
  workspaceStateService,
  isMainWindowSender = () => true,
  logService
}: RegisterWorkspaceStateIpcOptions): () => void {
  const dispatch = createIpcDispatcher(ipcMain, {
    resolveContext: (sender) => {
      if (!isMainWindowSender(sender)) {
        throw new Error('Only the main window can access workspace state')
      }
      return sender
    },
    logService
  })

  return dispatch(WIKI_IPC_CONTRACT.workspaceState, {
    get: (_sender, rootPath) => workspaceStateService.getWorkspaceState(rootPath),
    save: (_sender, rootPath, update) => workspaceStateService.saveWorkspaceState(rootPath, update)
  })
}
