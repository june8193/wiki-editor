import { CONFIG_IPC_CHANNELS } from '@shared/ipc'
import { WIKI_IPC_CONTRACT } from '@shared/ipcContract'
import { ConfigService } from '../config/ConfigService'
import type { LogService } from '../logging/LogService'
import { registerContractIpc } from './ipcDispatcher'
import { broadcastIpcEvent, type IpcMainLike, type WebContentsLike } from './ipcHelpers'

export type { IpcMainLike, WebContentsLike }

/**
 * Registers config:* IPC handlers and broadcasts config changes to live renderer windows.
 */
export function registerConfigIpc(
  ipcMain: IpcMainLike,
  configService: ConfigService,
  getTargets: () => WebContentsLike[],
  logService?: LogService
): () => void {
  const removeHandlers = registerContractIpc(
    ipcMain,
    WIKI_IPC_CONTRACT.config,
    {
      get: () => configService.get(),
      update: (_sender, patch) => configService.update(patch),
      getConfigPath: () => configService.getConfigPath(),
      readRaw: () => configService.readRaw(),
      saveRaw: (_sender, raw) => configService.saveRaw(raw),
      toggleFavoriteWorkspace: (_sender, workspacePath, name) =>
        configService.toggleFavoriteWorkspace(workspacePath, name),
      removeFavoriteWorkspace: (_sender, workspacePath) =>
        configService.removeFavoriteWorkspace(workspacePath)
    },
    { logService }
  )

  const unsubscribe = configService.onChanged((updatedConfig) => {
    broadcastIpcEvent(getTargets, CONFIG_IPC_CHANNELS.changed, updatedConfig)
  })

  return () => {
    unsubscribe()
    removeHandlers()
  }
}
