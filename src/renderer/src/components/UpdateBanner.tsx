import { Download, RefreshCw, X } from 'lucide-react'
import type { AppUpdateStatus } from '@shared/update'

export interface UpdateBannerProps {
  status: AppUpdateStatus
  isDismissed: boolean
  isInstalling: boolean
  onInstall: () => void
  onDismiss: () => void
  onRetry: () => void
}

/**
 * Returns whether the given update status should be surfaced in the top slim banner.
 * Automatic background checks stay silent except when a new version is ready to install.
 */
export function isUpdateBannerVisible(status: AppUpdateStatus, isDismissed: boolean): boolean {
  if (isDismissed || status.state === 'idle') {
    return false
  }
  if (status.source === 'auto') {
    return status.state === 'downloaded'
  }
  return true
}

function clampPercent(percent: number): number {
  if (!Number.isFinite(percent)) return 0
  return Math.max(0, Math.min(100, Math.round(percent)))
}

/**
 * Top slim update banner rendered beneath the main window title bar.
 */
export function UpdateBanner({
  status,
  isDismissed,
  isInstalling,
  onInstall,
  onDismiss,
  onRetry
}: UpdateBannerProps) {
  if (!isUpdateBannerVisible(status, isDismissed)) {
    return null
  }

  const isError = status.state === 'error'
  const isReady = status.state === 'downloaded'
  const role = isError ? 'alert' : 'status'
  const variantClass = isError ? 'is-error' : isReady ? 'is-ready' : 'is-info'
  const downloadPercent = status.state === 'downloading' ? clampPercent(status.percent) : null

  return (
    <div className={`update-banner ${variantClass}`} role={role} aria-live="polite">
      <div className="update-banner-content">
        <span className="update-banner-icon" aria-hidden="true">
          {status.state === 'checking' ? (
            <RefreshCw size={14} className="update-banner-spin" />
          ) : (
            <Download size={14} />
          )}
        </span>
        <span className="update-banner-message">
          {status.state === 'checking' && '업데이트를 확인하는 중입니다...'}
          {status.state === 'available' &&
            `새 버전 v${status.version}을 찾았습니다. 다운로드를 준비하는 중입니다...`}
          {status.state === 'downloading' &&
            `v${status.version} 업데이트 다운로드 중... (${downloadPercent}%)`}
          {status.state === 'downloaded' &&
            `새 버전 v${status.version} 업데이트가 준비되었습니다.`}
          {status.state === 'up-to-date' &&
            `현재 최신 버전(v${status.currentVersion})을 사용 중입니다.`}
          {status.state === 'unsupported' &&
            '개발(미패키징) 환경에서는 자동 업데이트를 사용할 수 없습니다.'}
          {status.state === 'error' && `업데이트 확인 실패: ${status.message}`}
        </span>
        {downloadPercent !== null && (
          <span
            className="update-banner-progress"
            role="progressbar"
            aria-valuenow={downloadPercent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="업데이트 다운로드 진행률"
          >
            <span
              className="update-banner-progress-fill"
              style={{ width: `${downloadPercent}%` }}
            />
          </span>
        )}
      </div>

      <div className="update-banner-actions">
        {status.state === 'downloaded' && (
          <>
            <button
              type="button"
              className="update-banner-primary-btn"
              disabled={isInstalling}
              onClick={onInstall}
            >
              {isInstalling ? '설치 준비 중...' : '지금 재시작하여 설치'}
            </button>
            <button
              type="button"
              className="update-banner-secondary-btn"
              disabled={isInstalling}
              onClick={onDismiss}
            >
              나중에
            </button>
          </>
        )}
        {status.state === 'error' && (
          <button
            type="button"
            className="update-banner-secondary-btn"
            onClick={onRetry}
          >
            다시 시도
          </button>
        )}
        {status.state !== 'downloaded' && (
          <button
            type="button"
            className="update-banner-close-btn"
            aria-label="닫기"
            onClick={onDismiss}
          >
            <X size={14} />
          </button>
        )}
      </div>
    </div>
  )
}
