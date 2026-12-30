import { writeFile } from 'node:fs/promises'
import { release as getOsRelease } from 'node:os'
import { join } from 'node:path'
import { WIKI_ASSET_SCHEME } from '@shared/assets'
import {
  handleWikiAssetRequest,
  WIKI_ASSET_PRIVILEGED_SCHEME
} from './protocol/wikiAssetProtocol'
import {
  app,
  BrowserWindow,
  ClipboardItem,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  type MessageBoxOptions,
  nativeImage,
  protocol,
  screen,
  session,
  shell
} from 'electron'
import { autoUpdater } from 'electron-updater'
import { ConfigService } from './config/ConfigService'
import { GitService } from './git/GitService'
import { registerMainIpc } from './ipc/registerMainIpc'
import type { AppEnvironmentInfo } from './logging/formatBugReport'
import { createHelpMenuActions } from './logging/helpMenuActions'
import { LogService } from './logging/LogService'
import { registerProcessLifecycleLogging } from './logging/processLifecycleLogging'
import { createVersionMessageBoxOptions } from './menu'
import { AutoUpdateService } from './update/AutoUpdateService'
import { WindowManager } from './windowManager'
import { WorkspaceStateService } from './workspace/WorkspaceStateService'
import { registerRendererCsp, registerWindowNavigationGuard } from './window'

function getActiveWindow(): BrowserWindow | undefined {
  const focused = BrowserWindow.getFocusedWindow()
  if (focused && !focused.isDestroyed()) {
    return focused
  }
  return BrowserWindow.getAllWindows().find((win) => !win.isDestroyed())
}

function showMessageBox(options: MessageBoxOptions): Promise<Electron.MessageBoxReturnValue> {
  const targetWindow = getActiveWindow()
  return targetWindow ? dialog.showMessageBox(targetWindow, options) : dialog.showMessageBox(options)
}

const logService = new LogService(join(app.getPath('userData'), 'logs'))

protocol.registerSchemesAsPrivileged([WIKI_ASSET_PRIVILEGED_SCHEME])

let disposeMainIpc: (() => void) | undefined
let disposeWikiAssetProtocol: (() => void) | undefined
let autoUpdateService: AutoUpdateService | undefined
let isInstallingUpdate = false
let windowManager: WindowManager | undefined
let workspaceStateService: WorkspaceStateService | undefined

function disposeMainResources(): Promise<void> | undefined {
  const flushWorkspaceState = workspaceStateService?.flush()
  workspaceStateService = undefined
  disposeWikiAssetProtocol?.()
  disposeWikiAssetProtocol = undefined
  disposeMainIpc?.()
  disposeMainIpc = undefined
  autoUpdateService?.dispose()
  autoUpdateService = undefined
  windowManager?.dispose()
  windowManager = undefined
  return flushWorkspaceState
}

registerProcessLifecycleLogging({
  logService,
  processTarget: process,
  appTarget: app,
  getReadyData: () => ({
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch
  }),
  onWillQuit: disposeMainResources
})

void app.whenReady().then(async () => {
  const configPath = join(app.getPath('userData'), 'config.json')
  const configService = new ConfigService(configPath, { logService })
  const initialConfig = await configService.get()
  const workspaceStatePath = join(app.getPath('userData'), 'workspace-state.json')
  const activeWorkspaceStateService = new WorkspaceStateService(workspaceStatePath, { logService })
  workspaceStateService = activeWorkspaceStateService

  protocol.handle(WIKI_ASSET_SCHEME, (request) =>
    handleWikiAssetRequest(request, () => windowManager?.getWorkspaceServices() ?? [])
  )
  registerRendererCsp(session.defaultSession, {
    isDev: Boolean(process.env.ELECTRON_RENDERER_URL)
  })
  disposeWikiAssetProtocol = () => {
    protocol.unhandle(WIKI_ASSET_SCHEME)
  }
  const gitService = new GitService({
    logService,
    trashItem: (targetPath) => shell.trashItem(targetPath)
  })

  windowManager = new WindowManager({
    preloadPath: join(__dirname, '../preload/index.js'),
    rendererUrl: process.env.ELECTRON_RENDERER_URL,
    rendererFilePath: join(__dirname, '../renderer/index.html'),
    windowIconPath: join(__dirname, '../../build/icon.png'),
    configService,
    gitService,
    logService,
    trashItem: (targetPath) => shell.trashItem(targetPath),
    initialAutoSaveConfig: {
      autoSave: initialConfig.autoSave,
      autoSaveDelayMs: initialConfig.autoSaveDelayMs
    },
    initialTheme: initialConfig.theme,
    appVersion: app.getVersion(),
    createWindow: (options) => {
      const win = new BrowserWindow(options)
      registerWindowNavigationGuard(win.webContents)
      return win
    },
    screen,
    getFocusedWindow: () => BrowserWindow.getFocusedWindow() ?? undefined
  })

  const activeWindowManager = windowManager
  const environment: AppEnvironmentInfo = {
    appVersion: app.getVersion(),
    versions: process.versions,
    os: {
      platform: process.platform,
      release: getOsRelease(),
      arch: process.arch
    }
  }

  const { onCopyBugReport, onOpenLogFolder } = createHelpMenuActions({
    logService,
    environment,
    writeClipboardText: (text) => clipboard.writeText(text),
    showMessageBox,
    openPath: (targetPath) => shell.openPath(targetPath)
  })

  const activeUpdateService = new AutoUpdateService({
    updater: autoUpdater,
    isPackaged: app.isPackaged,
    currentVersion: app.getVersion(),
    logService,
    prepareQuitAndInstall: async () => {
      if (!windowManager) return true
      isInstallingUpdate = true
      try {
        const approved = await windowManager.prepareAllWindowsForQuit()
        if (!approved) {
          isInstallingUpdate = false
        }
        return approved
      } catch (error) {
        isInstallingUpdate = false
        throw error
      }
    }
  })
  autoUpdateService = activeUpdateService

  disposeMainIpc = registerMainIpc({
    ipcMain,
    logService,
    configService,
    workspaceStateService: activeWorkspaceStateService,
    gitService,
    windowManager: activeWindowManager,
    updateService: activeUpdateService,
    clipboard: {
      writeText: (text) => clipboard.writeText(text),
      writeImage: (image: Electron.NativeImage) =>
        clipboard.write([
          new ClipboardItem({
            'image/png': new Blob([new Uint8Array(image.toPNG())], { type: 'image/png' })
          })
        ])
    },
    shell: {
      openExternal: (url) => shell.openExternal(url)
    },
    diagram: {
      createImageFromBuffer: (buffer) => nativeImage.createFromBuffer(buffer),
      showSaveDialog: (options) => {
        const targetWindow = getActiveWindow()
        return targetWindow
          ? dialog.showSaveDialog(targetWindow, options)
          : dialog.showSaveDialog(options)
      },
      writeFile: (filePath, data) =>
        typeof data === 'string' ? writeFile(filePath, data, 'utf8') : writeFile(filePath, data)
    },
    workspace: {
      selectDirectory: async (sender) => {
        const senderWindow = activeWindowManager.getWindowForSender(sender)
        const targetWindow =
          (senderWindow && senderWindow instanceof BrowserWindow ? senderWindow : undefined) ??
          getActiveWindow()
        const options = { properties: ['openDirectory'] as Array<'openDirectory'> }
        const result = targetWindow
          ? await dialog.showOpenDialog(targetWindow, options)
          : await dialog.showOpenDialog(options)
        return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0]
      }
    },
    menu: {
      onQuit: () => {
        app.quit()
      },
      onCopyBugReport: () => {
        void onCopyBugReport()
      },
      onOpenLogFolder: () => {
        void onOpenLogFolder()
      },
      onShowVersion: () => {
        const options = createVersionMessageBoxOptions(environment)
        void showMessageBox(options)
      },
      onCheckForUpdates: () => {
        void activeUpdateService.checkForUpdates('manual')
      }
    }
  })
  Menu.setApplicationMenu(null)

  windowManager.createMainWindow()
  void activeUpdateService.startAutoCheck(initialConfig.autoCheckUpdates)
})

app.on('window-all-closed', () => {
  if (!isInstallingUpdate) {
    app.quit()
  }
})
