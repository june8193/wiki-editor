import { DEFAULT_APP_CONFIG, type AppConfig } from '@shared/config'
import { toErrorMessage } from '@shared/errors'
import type { WikiConfigApi } from '@shared/ipc'
import { removeRecentWorkspace as removeRecentWorkspaceFromList } from '@shared/workspace'

export type ConfigPatch = Partial<AppConfig>

export interface ConfigStoreSnapshot {
  config: AppConfig
  configPath: string
}

export type ConfigStoreApi = Pick<
  WikiConfigApi,
  | 'get'
  | 'update'
  | 'getConfigPath'
  | 'toggleFavoriteWorkspace'
  | 'removeFavoriteWorkspace'
  | 'onChanged'
>

export interface ConfigStoreOptions {
  configApi: ConfigStoreApi
  onError: (message: string | null, error?: unknown) => void
  onExternalConfigCommitted?: () => void
  onInitialConfigLoaded?: (config: AppConfig) => void
}

/**
 * Framework-agnostic global AppConfig store managing loading, optimistic patch updates,
 * concurrent mutation ordering, rollback on failure, and change broadcast reconciliation.
 */
export class ConfigStore {
  private readonly configApi: ConfigStoreApi
  private readonly onError: (message: string | null, error?: unknown) => void
  private readonly onExternalConfigCommitted?: () => void
  private readonly onInitialConfigLoaded?: (config: AppConfig) => void

  private snapshot: ConfigStoreSnapshot = {
    config: DEFAULT_APP_CONFIG,
    configPath: ''
  }
  private readonly listeners = new Set<() => void>()
  private lastCommittedConfig: AppConfig = DEFAULT_APP_CONFIG
  private eventSeq = 0
  private latestMutationSeq = 0
  private lastCommittedSeq = 0
  private inFlightUpdates = 0
  private hasMutationCommit = false
  private runId = 0
  private unsubscribeChanged: (() => void) | null = null

  constructor(options: ConfigStoreOptions) {
    this.configApi = options.configApi
    this.onError = options.onError
    this.onExternalConfigCommitted = options.onExternalConfigCommitted
    this.onInitialConfigLoaded = options.onInitialConfigLoaded
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot = (): ConfigStoreSnapshot => this.snapshot

  private emit(): void {
    for (const listener of this.listeners) {
      listener()
    }
  }

  private setConfig(nextConfig: AppConfig): void {
    this.snapshot = { ...this.snapshot, config: nextConfig }
    this.emit()
  }

  private recordCommittedConfig(committed: AppConfig, shouldApplyToUi: boolean): void {
    this.lastCommittedConfig = committed
    if (shouldApplyToUi) {
      this.setConfig(committed)
    }
  }

  private setConfigPath(nextPath: string): void {
    if (this.snapshot.configPath === nextPath) return
    this.snapshot = { ...this.snapshot, configPath: nextPath }
    this.emit()
  }

  private isRunning(): boolean {
    return this.unsubscribeChanged !== null
  }

  private async runMutation(
    optimisticUpdate: (prev: AppConfig) => AppConfig,
    perform: () => Promise<AppConfig>,
    fallbackError: string
  ): Promise<boolean> {
    const activeRunId = this.runId
    const seq = ++this.eventSeq
    this.latestMutationSeq = seq
    this.inFlightUpdates += 1
    this.onError(null)

    this.setConfig(optimisticUpdate(this.snapshot.config))

    try {
      const saved = await perform()
      if (this.runId !== activeRunId || !this.isRunning()) return false
      this.inFlightUpdates -= 1
      this.hasMutationCommit = true
      if (seq >= this.lastCommittedSeq) {
        this.lastCommittedSeq = seq
        this.recordCommittedConfig(
          saved,
          seq === this.latestMutationSeq || this.inFlightUpdates === 0
        )
      } else if (this.inFlightUpdates === 0) {
        this.setConfig(this.lastCommittedConfig)
      }
      return true
    } catch (error: unknown) {
      if (this.runId !== activeRunId || !this.isRunning()) return false
      this.inFlightUpdates -= 1
      if (seq === this.latestMutationSeq || this.inFlightUpdates === 0) {
        this.setConfig(this.lastCommittedConfig)
      }
      if (seq === this.latestMutationSeq) {
        this.onError(toErrorMessage(error, fallbackError), error)
      }
      return false
    }
  }

  update = (patch: ConfigPatch, fallbackError = '설정 저장에 실패했습니다.'): Promise<boolean> => {
    return this.runMutation(
      (prev) => ({ ...prev, ...patch }),
      () => this.configApi.update(patch),
      fallbackError
    )
  }

  toggleFavoriteWorkspace = (workspacePath: string, name: string): Promise<boolean> => {
    return this.runMutation(
      (prev) => prev,
      () => this.configApi.toggleFavoriteWorkspace(workspacePath, name),
      '즐겨찾기 설정 변경에 실패했습니다.'
    )
  }

  removeFavoriteWorkspace = (workspacePath: string): Promise<boolean> => {
    return this.runMutation(
      (prev) => prev,
      () => this.configApi.removeFavoriteWorkspace(workspacePath),
      '즐겨찾기 해제에 실패했습니다.'
    )
  }

  removeRecentWorkspace = (workspacePath: string): Promise<boolean> => {
    const nextRecents = removeRecentWorkspaceFromList(
      this.snapshot.config.recentWorkspaces,
      workspacePath
    )
    return this.update(
      { recentWorkspaces: nextRecents },
      '최근 워크스페이스 목록 갱신에 실패했습니다.'
    )
  }

  start = (): (() => void) => {
    if (this.unsubscribeChanged) {
      return () => {
        this.dispose()
      }
    }

    const activeRunId = ++this.runId
    const isActive = (): boolean => this.runId === activeRunId && this.unsubscribeChanged !== null

    this.unsubscribeChanged = this.configApi.onChanged((updatedConfig) => {
      if (!isActive()) return
      this.hasMutationCommit = true
      this.lastCommittedSeq = ++this.eventSeq
      this.recordCommittedConfig(updatedConfig, this.inFlightUpdates === 0)
      this.onExternalConfigCommitted?.()
    })

    void this.configApi
      .getConfigPath()
      .then((resolvedPath) => {
        if (isActive()) {
          this.setConfigPath(resolvedPath)
        }
      })
      .catch((error: unknown) => {
        if (isActive()) {
          this.onError(toErrorMessage(error, '설정 경로를 불러오지 못했습니다.'), error)
        }
      })

    void this.configApi
      .get()
      .then((loadedConfig) => {
        if (!isActive()) return
        if (!this.hasMutationCommit) {
          this.recordCommittedConfig(loadedConfig, this.inFlightUpdates === 0)
        }
        this.onInitialConfigLoaded?.(loadedConfig)
      })
      .catch((error: unknown) => {
        if (!isActive()) return
        this.onError(toErrorMessage(error, '설정을 불러오지 못했습니다.'), error)
      })

    return () => {
      this.dispose()
    }
  }

  dispose = (): void => {
    this.runId += 1
    this.inFlightUpdates = 0
    this.unsubscribeChanged?.()
    this.unsubscribeChanged = null
  }
}
