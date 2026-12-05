import { useCallback, useEffect, useState } from 'react'
import { toErrorMessage } from '@shared/errors'
import type { WikiApi } from '@shared/ipc'
import type { AppUpdateStatus } from '@shared/update'

const INITIAL_UPDATE_STATUS: AppUpdateStatus = { state: 'idle' }

export interface UseAppUpdateOptions {
  wikiApi: WikiApi
  onError: (message: string, error?: unknown) => void
}

export interface AppUpdateController {
  status: AppUpdateStatus
  isDismissed: boolean
  isInstalling: boolean
  checkForUpdates: () => void
  installUpdate: () => void
  dismissBanner: () => void
}

/**
 * Subscribes to main-process auto-update status changes and exposes banner actions
 * for manual checking, restart-and-install, and session dismissal.
 */
export function useAppUpdate({ wikiApi, onError }: UseAppUpdateOptions): AppUpdateController {
  const [status, setStatus] = useState<AppUpdateStatus>(INITIAL_UPDATE_STATUS)
  const [isDismissed, setIsDismissed] = useState(false)
  const [isInstalling, setIsInstalling] = useState(false)

  useEffect(() => {
    const updateApi = wikiApi.update
    if (!updateApi) return

    let active = true
    let receivedEvent = false
    const unsubscribe = updateApi.onStatusChanged((nextStatus) => {
      receivedEvent = true
      setStatus(nextStatus)
      setIsDismissed(false)
    })

    void updateApi
      .getStatus()
      .then((initialStatus) => {
        if (active && !receivedEvent) {
          setStatus(initialStatus)
        }
      })
      .catch(() => undefined)

    return () => {
      active = false
      unsubscribe()
    }
  }, [wikiApi])

  const checkForUpdates = useCallback((): void => {
    setIsDismissed(false)
    if (wikiApi.update) {
      void wikiApi.update
        .checkForUpdates()
        .then((nextStatus) => {
          setStatus(nextStatus)
        })
        .catch((error: unknown) => {
          onError(toErrorMessage(error, '업데이트를 확인하지 못했습니다.'), error)
        })
      return
    }

    void wikiApi.menu.runAction?.('check-for-updates')?.catch((error: unknown) => {
      onError(toErrorMessage(error, '업데이트를 확인하지 못했습니다.'), error)
    })
  }, [onError, wikiApi])

  const installUpdate = useCallback((): void => {
    const updateApi = wikiApi.update
    if (!updateApi || isInstalling) return

    setIsInstalling(true)
    void updateApi
      .quitAndInstall()
      .then((approved) => {
        if (!approved) {
          setIsInstalling(false)
        }
      })
      .catch((error: unknown) => {
        setIsInstalling(false)
        onError(toErrorMessage(error, '업데이트를 설치하지 못했습니다.'), error)
      })
  }, [isInstalling, onError, wikiApi])

  const dismissBanner = useCallback((): void => {
    setIsDismissed(true)
  }, [])

  return {
    status,
    isDismissed,
    isInstalling,
    checkForUpdates,
    installUpdate,
    dismissBanner
  }
}
