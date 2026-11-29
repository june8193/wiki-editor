import { WINDOW_IPC_CHANNELS } from '@shared/ipc'
import { WIKI_IPC_CONTRACT } from '@shared/ipcContract'
import type {
  AcceptTabDragDropInput,
  AcceptTabDragDropResult,
  ActiveTabDragSession,
  DetachTabToNewWindowResult,
  TabDragEndInput,
  TabDragEndResult,
  TabDragResolution,
  TabDragStartInput,
  TabTransferPayload,
  WindowInitContext
} from '@shared/window'
import type { LogService } from '../logging/LogService'
import { registerContractIpc } from './ipcDispatcher'
import { broadcastIpcEvent, type IpcMainLike, type WebContentsLike } from './ipcHelpers'

export interface WindowIpcCoordinator {
  onTabDragStateChanged(
    listener: (session: ActiveTabDragSession | null, targets?: WebContentsLike[]) => void
  ): () => void
  getWebContentsTargets(): WebContentsLike[]
  getWindowInitContext(sender: unknown): WindowInitContext
  detachTabToNewWindow(sender: unknown, payload: TabTransferPayload): DetachTabToNewWindowResult
  startTabDrag(sender: unknown, input: TabDragStartInput): ActiveTabDragSession
  updateTabDragOutcome(
    sender: unknown,
    dragSessionId: string,
    outcome: TabDragResolution
  ): ActiveTabDragSession | null
  acceptTabDragDrop(sender: unknown, input?: AcceptTabDragDropInput): AcceptTabDragDropResult
  endTabDrag(sender: unknown, input: TabDragEndInput): TabDragEndResult
  closeCurrentWindow(sender: unknown): void
  resolveCloseRequest(sender: unknown, approved: boolean): void
  setCloseFlushEnabled(sender: unknown, enabled: boolean): void
}

export interface RegisterWindowIpcOptions {
  ipcMain: IpcMainLike
  windowManager: WindowIpcCoordinator
  logService?: LogService
}

/**
 * Registers window:* IPC handlers for role discovery, auxiliary detachment, drag coordination, and closing.
 */
export function registerWindowIpc({
  ipcMain,
  windowManager,
  logService
}: RegisterWindowIpcOptions): () => void {
  const unsubscribeDragState = windowManager.onTabDragStateChanged((session, targets) => {
    broadcastIpcEvent(
      () => targets ?? windowManager.getWebContentsTargets(),
      WINDOW_IPC_CHANNELS.dragStateChanged,
      session
    )
  })

  const disposeHandlers = registerContractIpc(
    ipcMain,
    WIKI_IPC_CONTRACT.window,
    {
      getInitContext: (sender) => windowManager.getWindowInitContext(sender),
      detachTabToNewWindow: (sender, payload) =>
        windowManager.detachTabToNewWindow(sender, payload),
      startTabDrag: (sender, input) => windowManager.startTabDrag(sender, input),
      updateTabDragOutcome: (sender, dragSessionId, outcome) =>
        windowManager.updateTabDragOutcome(sender, dragSessionId, outcome),
      acceptTabDragDrop: (sender, input) => windowManager.acceptTabDragDrop(sender, input),
      endTabDrag: (sender, input) => windowManager.endTabDrag(sender, input),
      closeCurrent: (sender) => {
        windowManager.closeCurrentWindow(sender)
      },
      resolveCloseRequest: (sender, approved) => {
        windowManager.resolveCloseRequest(sender, Boolean(approved))
      },
      setCloseFlushEnabled: (sender, enabled) => {
        windowManager.setCloseFlushEnabled(sender, Boolean(enabled))
      }
    },
    { logService }
  )

  return () => {
    unsubscribeDragState()
    disposeHandlers()
  }
}
