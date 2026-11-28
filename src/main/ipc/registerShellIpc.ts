import { WIKI_IPC_CONTRACT } from '@shared/ipcContract'
import { normalizeAllowedHttpUrl } from '@shared/urlSecurity'
import type { LogService } from '../logging/LogService'
import { registerContractIpc } from './ipcDispatcher'
import type { IpcMainLike } from './ipcHelpers'

export interface RegisterShellIpcOptions {
  ipcMain: IpcMainLike
  openExternal: (url: string) => Promise<void>
  logService?: LogService
}

/**
 * Registers shell:* IPC handlers usable from both main and auxiliary windows,
 * validating external URLs to `http`/`https` before invoking OS `shell.openExternal`.
 */
export function registerShellIpc({
  ipcMain,
  openExternal,
  logService
}: RegisterShellIpcOptions): () => void {
  return registerContractIpc(
    ipcMain,
    WIKI_IPC_CONTRACT.shell,
    {
      openExternalUrl: async (_sender, rawUrl) => {
        const normalizedUrl = normalizeAllowedHttpUrl(rawUrl)
        if (!normalizedUrl) {
          return false
        }
        await openExternal(normalizedUrl)
        return true
      }
    },
    { logService }
  )
}
