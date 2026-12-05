import { UPDATE_IPC_CHANNELS } from '@shared/ipc'
import { WIKI_IPC_CONTRACT } from '@shared/ipcContract'
import type { LogService } from '../logging/LogService'
import type { AutoUpdateService } from '../update/AutoUpdateService'
import { registerContractIpc } from './ipcDispatcher'
import { broadcastIpcEvent, type IpcMainLike, type WebContentsLike } from './ipcHelpers'

export interface RegisterUpdateIpcOptions {
  ipcMain: IpcMainLike
  updateService: AutoUpdateService
  getTargets: () => WebContentsLike[]
  logService?: LogService
}

/**
 * Registers update:* IPC handlers and broadcasts update status changes to main windows.
 */
export function registerUpdateIpc({
  ipcMain,
  updateService,
  getTargets,
  logService
}: RegisterUpdateIpcOptions): () => void {
  const removeHandlers = registerContractIpc(
    ipcMain,
    WIKI_IPC_CONTRACT.update,
    {
      checkForUpdates: () => updateService.checkForUpdates('manual'),
      getStatus: () => updateService.getStatus(),
      quitAndInstall: () => updateService.quitAndInstall()
    },
    { logService }
  )

  const unsubscribe = updateService.onStatusChanged((status) => {
    broadcastIpcEvent(getTargets, UPDATE_IPC_CHANNELS.statusChanged, status)
  })

  return () => {
    unsubscribe()
    removeHandlers()
  }
}
