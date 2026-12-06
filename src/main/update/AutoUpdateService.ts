import type { AppUpdateSource, AppUpdateStatus } from '@shared/update'
import type { LogService } from '../logging/LogService'

export interface AppUpdaterLike {
  autoDownload: boolean
  autoInstallOnAppQuit: boolean
  checkForUpdates(): Promise<unknown>
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void
  on(event: 'checking-for-update', listener: () => void): this
  on(event: 'update-available', listener: (info: { version: string }) => void): this
  on(event: 'update-not-available', listener: (info: { version: string }) => void): this
  on(event: 'download-progress', listener: (progress: { percent: number }) => void): this
  on(event: 'update-downloaded', listener: (info: { version: string }) => void): this
  on(event: 'error', listener: (error: Error) => void): this
  removeListener(event: string, listener: (...args: any[]) => void): this
}

export interface AutoUpdateServiceOptions {
  updater: AppUpdaterLike
  isPackaged: boolean
  currentVersion: string
  logService?: Pick<LogService, 'warn' | 'error'>
  prepareQuitAndInstall?: () => Promise<boolean>
}

export type UpdateStatusListener = (status: AppUpdateStatus) => void

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function clampPercent(percent: number): number {
  if (!Number.isFinite(percent)) return 0
  return Math.max(0, Math.min(100, Math.round(percent)))
}

/**
 * Manages the application auto-update state machine around an injected AppUpdater adapter.
 */
export class AutoUpdateService {
  private readonly updater: AppUpdaterLike
  private readonly isPackaged: boolean
  private readonly currentVersion: string
  private readonly logService?: Pick<LogService, 'warn' | 'error'>
  private readonly prepareQuitAndInstall?: () => Promise<boolean>
  private readonly listeners = new Set<UpdateStatusListener>()

  private status: AppUpdateStatus = { state: 'idle' }
  private activeSource: AppUpdateSource = 'auto'
  private lastAvailableVersion = ''
  private hasStartedAutoCheck = false
  private disposed = false
  private installingPromise: Promise<boolean> | null = null

  private readonly handleCheckingForUpdate = (): void => {
    this.setStatus({ state: 'checking', source: this.activeSource })
  }

  private readonly handleUpdateAvailable = (info: { version: string }): void => {
    this.lastAvailableVersion = info.version
    this.setStatus({
      state: 'available',
      version: info.version,
      source: this.activeSource
    })
  }

  private readonly handleUpdateNotAvailable = (): void => {
    this.setStatus({
      state: 'up-to-date',
      currentVersion: this.currentVersion,
      source: this.activeSource
    })
  }

  private readonly handleDownloadProgress = (progress: { percent: number }): void => {
    const version =
      this.lastAvailableVersion ||
      (this.status.state === 'available' || this.status.state === 'downloading'
        ? this.status.version
        : '')
    this.setStatus({
      state: 'downloading',
      version,
      percent: clampPercent(progress.percent),
      source: this.activeSource
    })
  }

  private readonly handleUpdateDownloaded = (info: { version: string }): void => {
    this.lastAvailableVersion = info.version
    this.setStatus({
      state: 'downloaded',
      version: info.version,
      source: this.activeSource
    })
  }

  private readonly handleError = (error: Error): void => {
    const message = toErrorMessage(error)
    this.logCheckFailure(this.activeSource, message)
    this.setStatus({
      state: 'error',
      message,
      source: this.activeSource
    })
  }

  constructor(options: AutoUpdateServiceOptions) {
    this.updater = options.updater
    this.isPackaged = options.isPackaged
    this.currentVersion = options.currentVersion
    this.logService = options.logService
    this.prepareQuitAndInstall = options.prepareQuitAndInstall

    this.updater.autoDownload = true
    this.updater.autoInstallOnAppQuit = true

    this.updater.on('checking-for-update', this.handleCheckingForUpdate)
    this.updater.on('update-available', this.handleUpdateAvailable)
    this.updater.on('update-not-available', this.handleUpdateNotAvailable)
    this.updater.on('download-progress', this.handleDownloadProgress)
    this.updater.on('update-downloaded', this.handleUpdateDownloaded)
    this.updater.on('error', this.handleError)
  }

  getStatus(): AppUpdateStatus {
    return this.status
  }

  onStatusChanged(listener: UpdateStatusListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  async startAutoCheck(autoCheckUpdates: boolean): Promise<AppUpdateStatus> {
    if (this.disposed || !this.isPackaged || !autoCheckUpdates || this.hasStartedAutoCheck) {
      return this.status
    }
    this.hasStartedAutoCheck = true
    return this.checkForUpdates('auto')
  }

  async checkForUpdates(source: AppUpdateSource = 'manual'): Promise<AppUpdateStatus> {
    if (this.disposed) {
      return this.status
    }
    if (!this.isPackaged) {
      if (source === 'manual') {
        this.setStatus({ state: 'unsupported', reason: 'not-packaged', source: 'manual' })
      }
      return this.status
    }
    if (this.status.state === 'checking' || this.status.state === 'downloading') {
      return this.status
    }
    if (this.status.state === 'downloaded') {
      this.setStatus({ state: 'downloaded', version: this.status.version, source })
      return this.status
    }

    this.activeSource = source
    this.setStatus({ state: 'checking', source })

    try {
      await this.updater.checkForUpdates()
    } catch (error) {
      if (this.status.state !== 'error') {
        const message = toErrorMessage(error)
        this.logCheckFailure(source, message)
        this.setStatus({ state: 'error', message, source })
      }
    }

    return this.status
  }

  async quitAndInstall(): Promise<boolean> {
    if (this.disposed || this.status.state !== 'downloaded') {
      return false
    }
    if (this.installingPromise) {
      return this.installingPromise
    }

    this.installingPromise = (async () => {
      const approved = this.prepareQuitAndInstall ? await this.prepareQuitAndInstall() : true
      if (!approved || this.disposed) {
        return false
      }
      this.updater.quitAndInstall(true, true)
      return true
    })()

    try {
      return await this.installingPromise
    } finally {
      this.installingPromise = null
    }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.updater.removeListener('checking-for-update', this.handleCheckingForUpdate)
    this.updater.removeListener('update-available', this.handleUpdateAvailable)
    this.updater.removeListener('update-not-available', this.handleUpdateNotAvailable)
    this.updater.removeListener('download-progress', this.handleDownloadProgress)
    this.updater.removeListener('update-downloaded', this.handleUpdateDownloaded)
    this.updater.removeListener('error', this.handleError)
    this.listeners.clear()
  }

  private logCheckFailure(source: AppUpdateSource, message: string): void {
    if (source === 'auto') {
      this.logService?.warn('app', 'Background update check failed', { data: { message } })
    } else {
      this.logService?.error('app', 'Manual update check failed', { data: { message } })
    }
  }

  private setStatus(nextStatus: AppUpdateStatus): void {
    this.status = nextStatus
    for (const listener of this.listeners) {
      listener(nextStatus)
    }
  }
}
