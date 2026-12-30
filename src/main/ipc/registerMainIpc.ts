import type { ConfigService } from '../config/ConfigService'
import type { GitService } from '../git/GitService'
import type { LogService } from '../logging/LogService'
import type { AutoUpdateService } from '../update/AutoUpdateService'
import type { WorkspaceFsService } from '../workspace/WorkspaceFsService'
import type { WorkspaceStateService } from '../workspace/WorkspaceStateService'
import type { IpcMainLike, IpcSessionSource, WebContentsLike } from './ipcHelpers'
import {
  type BufferIpcSession,
  type BufferWebContentsLike,
  registerBufferIpc
} from './registerBufferIpc'
import { registerClipboardIpc } from './registerClipboardIpc'
import { registerConfigIpc } from './registerConfigIpc'
import {
  type NativeImageLike,
  registerDiagramIpc,
  type SaveDiagramDialogOptions,
  type SaveDiagramDialogResult
} from './registerDiagramIpc'
import { type FrontmatterIpcSession, registerFrontmatterIpc } from './registerFrontmatterIpc'
import { registerGitIpc } from './registerGitIpc'
import { registerLogIpc } from './registerLogIpc'
import { registerMenuIpc } from './registerMenuIpc'
import { registerShellIpc } from './registerShellIpc'
import { registerTerminalIpc, type TerminalIpcSession } from './registerTerminalIpc'
import { registerUpdateIpc } from './registerUpdateIpc'
import { registerWindowIpc, type WindowIpcCoordinator } from './registerWindowIpc'
import {
  registerWorkspaceIpc,
  type WorkspaceIpcCoordinator,
  type WorkspaceIpcSession
} from './registerWorkspaceIpc'
import { registerWorkspaceStateIpc } from './registerWorkspaceStateIpc'

export interface MainIpcSession
  extends BufferIpcSession,
    Omit<FrontmatterIpcSession, 'getTargets'>,
    TerminalIpcSession,
    Omit<WorkspaceIpcSession, 'getTargets'> {}

export interface MainIpcWindowHost
  extends WindowIpcCoordinator,
    IpcSessionSource<MainIpcSession, BufferWebContentsLike> {
  openWorkspaceInSession: WorkspaceIpcCoordinator['openWorkspaceInSession']
  openWorkspaceInNewWindow?: WorkspaceIpcCoordinator['openWorkspaceInNewWindow']
  focusWorkspaceIfOpen?: WorkspaceIpcCoordinator['focusWorkspaceIfOpen']
  onSessionDisposed?: WorkspaceIpcCoordinator['onSessionDisposed']
  getMainWebContentsTargets(): WebContentsLike[]
  getWorkspaceServiceForSender(sender: unknown): WorkspaceFsService | undefined
  isMainWebContents(sender: unknown): boolean
}

export interface RegisterMainIpcOptions<TImage extends NativeImageLike = NativeImageLike> {
  ipcMain: IpcMainLike
  logService: LogService
  configService: ConfigService
  workspaceStateService: WorkspaceStateService
  gitService: GitService
  windowManager: MainIpcWindowHost
  updateService: AutoUpdateService
  clipboard: {
    writeText: (text: string) => void | Promise<void>
    writeImage: (image: TImage) => void | Promise<void>
  }
  shell: {
    openExternal: (url: string) => Promise<void>
  }
  diagram: {
    createImageFromBuffer: (buffer: Buffer) => TImage
    showSaveDialog: (options: SaveDiagramDialogOptions) => Promise<SaveDiagramDialogResult>
    writeFile: (filePath: string, data: Buffer | string) => Promise<void>
  }
  workspace: {
    selectDirectory: (sender?: WebContentsLike) => Promise<string | null>
  }
  menu: {
    onQuit: () => void
    onCopyBugReport: () => void
    onOpenLogFolder: () => void
    onShowVersion: () => void
    onCheckForUpdates?: () => void
  }
}

/**
 * Registers all 14 main-process IPC namespaces behind a single lifecycle boundary
 * with atomic rollback on partial registration failure and idempotent reverse-order disposal.
 */
export function registerMainIpc<TImage extends NativeImageLike = NativeImageLike>({
  ipcMain,
  logService,
  configService,
  workspaceStateService,
  gitService,
  windowManager,
  updateService,
  clipboard,
  shell,
  diagram,
  workspace,
  menu
}: RegisterMainIpcOptions<TImage>): () => void {
  const disposers: Array<() => void> = []
  let disposed = false

  const disposeAll = (): void => {
    if (disposed) {
      return
    }
    disposed = true
    while (disposers.length > 0) {
      const dispose = disposers.pop()
      dispose?.()
    }
  }

  try {
    disposers.push(registerLogIpc(ipcMain, logService))
    disposers.push(
      registerClipboardIpc({
        ipcMain,
        writeClipboardText: clipboard.writeText,
        logService
      })
    )
    disposers.push(
      registerShellIpc({
        ipcMain,
        openExternal: shell.openExternal,
        logService
      })
    )
    disposers.push(
      registerConfigIpc(
        ipcMain,
        configService,
        () => windowManager.getWebContentsTargets(),
        logService
      )
    )
    disposers.push(
      registerDiagramIpc({
        ipcMain,
        writeClipboardText: clipboard.writeText,
        createImageFromBuffer: diagram.createImageFromBuffer,
        writeClipboardImage: clipboard.writeImage,
        showSaveDialog: diagram.showSaveDialog,
        writeFile: diagram.writeFile,
        logService
      })
    )
    disposers.push(
      registerBufferIpc({
        ipcMain,
        configService,
        sessionSource: windowManager,
        logService
      })
    )
    disposers.push(
      registerWindowIpc({
        ipcMain,
        windowManager,
        logService
      })
    )
    disposers.push(
      registerGitIpc({
        ipcMain,
        gitService,
        resolveWorkspaceService: (sender) => windowManager.getWorkspaceServiceForSender(sender),
        logService
      })
    )
    disposers.push(
      registerWorkspaceIpc({
        ipcMain,
        configService,
        coordinator: windowManager,
        logService,
        selectDirectory: workspace.selectDirectory
      })
    )
    disposers.push(
      registerWorkspaceStateIpc({
        ipcMain,
        workspaceStateService,
        isMainWindowSender: (sender) => windowManager.isMainWebContents(sender),
        logService
      })
    )
    disposers.push(
      registerFrontmatterIpc({
        ipcMain,
        sessionSource: windowManager,
        logService
      })
    )
    disposers.push(
      registerTerminalIpc({
        ipcMain,
        sessionSource: windowManager,
        openExternal: shell.openExternal,
        logService
      })
    )
    disposers.push(
      registerUpdateIpc({
        ipcMain,
        updateService,
        getTargets: () => windowManager.getMainWebContentsTargets(),
        logService
      })
    )
    disposers.push(
      registerMenuIpc({
        ipcMain,
        onQuit: menu.onQuit,
        onCopyBugReport: menu.onCopyBugReport,
        onOpenLogFolder: menu.onOpenLogFolder,
        onShowVersion: menu.onShowVersion,
        onCheckForUpdates: menu.onCheckForUpdates,
        logService
      })
    )
  } catch (error) {
    disposeAll()
    throw error
  }

  return disposeAll
}
