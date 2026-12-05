export type AppUpdateSource = 'auto' | 'manual'

export type AppUpdateStatus =
  | { state: 'idle' }
  | { state: 'checking'; source: AppUpdateSource }
  | { state: 'available'; version: string; source: AppUpdateSource }
  | { state: 'downloading'; version: string; percent: number; source: AppUpdateSource }
  | { state: 'downloaded'; version: string; source: AppUpdateSource }
  | { state: 'up-to-date'; currentVersion: string; source: AppUpdateSource }
  | { state: 'unsupported'; reason: 'not-packaged'; source: 'manual' }
  | { state: 'error'; message: string; source: AppUpdateSource }
