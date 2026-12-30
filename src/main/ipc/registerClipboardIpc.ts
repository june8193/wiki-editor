import { WIKI_IPC_CONTRACT } from '@shared/ipcContract'
import type { LogService } from '../logging/LogService'
import { registerContractIpc } from './ipcDispatcher'
import type { IpcMainLike } from './ipcHelpers'

export interface RegisterClipboardIpcOptions {
  ipcMain: IpcMainLike
  writeClipboardText: (text: string) => void | Promise<void>
  logService?: LogService
}

/**
 * Registers the clipboard:write-text IPC handler for writing text to the OS clipboard.
 */
export function registerClipboardIpc({
  ipcMain,
  writeClipboardText,
  logService
}: RegisterClipboardIpcOptions): () => void {
  return registerContractIpc(
    ipcMain,
    WIKI_IPC_CONTRACT.clipboard,
    {
      writeText: async (_sender, text) => {
        if (typeof text !== 'string') {
          throw new Error('클립보드에 복사할 텍스트가 올바르지 않습니다.')
        }
        await writeClipboardText(text)
      }
    },
    { logService }
  )
}
