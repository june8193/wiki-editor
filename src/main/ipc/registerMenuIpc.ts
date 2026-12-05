import type { MainMenuAction } from '@shared/ipc'
import { WIKI_IPC_CONTRACT } from '@shared/ipcContract'
import type { LogService } from '../logging/LogService'
import { registerContractIpc } from './ipcDispatcher'
import type { IpcMainLike } from './ipcHelpers'

export interface RegisterMenuIpcOptions {
  ipcMain: IpcMainLike
  onQuit: () => void
  onCopyBugReport: () => void
  onOpenLogFolder: () => void
  onShowVersion: () => void
  onCheckForUpdates?: () => void
  logService?: LogService
}

function isMainMenuAction(value: unknown): value is MainMenuAction {
  return (
    value === 'quit' ||
    value === 'copy-bug-report' ||
    value === 'open-log-folder' ||
    value === 'show-version' ||
    value === 'check-for-updates'
  )
}

/**
 * Registers menu:run-action IPC handler for custom title-bar menu items backed by Electron main actions.
 */
export function registerMenuIpc({
  ipcMain,
  onQuit,
  onCopyBugReport,
  onOpenLogFolder,
  onShowVersion,
  onCheckForUpdates,
  logService
}: RegisterMenuIpcOptions): () => void {
  return registerContractIpc(
    ipcMain,
    WIKI_IPC_CONTRACT.menu,
    {
      runAction: (_sender, action) => {
        if (!isMainMenuAction(action)) {
          throw new Error('지원하지 않는 메뉴 작업입니다.')
        }
        switch (action) {
          case 'quit':
            onQuit()
            break
          case 'copy-bug-report':
            onCopyBugReport()
            break
          case 'open-log-folder':
            onOpenLogFolder()
            break
          case 'show-version':
            onShowVersion()
            break
          case 'check-for-updates':
            onCheckForUpdates?.()
            break
        }
      }
    },
    { logService }
  )
}
