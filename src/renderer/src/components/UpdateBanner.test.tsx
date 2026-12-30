import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { AppUpdateStatus } from '@shared/update'
import themeCss from '../styles/theme.css?raw'
import { UpdateBanner } from './UpdateBanner'

afterEach(() => {
  cleanup()
})

describe('UpdateBanner', () => {
  it('hides idle and non-downloaded auto update statuses', () => {
    const autoStatuses: AppUpdateStatus[] = [
      { state: 'idle' },
      { state: 'checking', source: 'auto' },
      { state: 'available', version: '2.0.0', source: 'auto' },
      { state: 'downloading', version: '2.0.0', percent: 42, source: 'auto' },
      { state: 'up-to-date', currentVersion: '1.14.0', source: 'auto' },
      { state: 'error', message: 'network error', source: 'auto' }
    ]

    for (const status of autoStatuses) {
      const { container, unmount } = render(
        <UpdateBanner
          status={status}
          isDismissed={false}
          isInstalling={false}
          onInstall={vi.fn()}
          onDismiss={vi.fn()}
          onRetry={vi.fn()}
        />
      )
      expect(container.firstChild).toBeNull()
      unmount()
    }
  })

  it('renders downloaded banner for auto source and invokes onInstall / onDismiss', () => {
    const onInstall = vi.fn()
    const onDismiss = vi.fn()

    render(
      <UpdateBanner
        status={{ state: 'downloaded', version: '2.0.0', source: 'auto' }}
        isDismissed={false}
        isInstalling={false}
        onInstall={onInstall}
        onDismiss={onDismiss}
        onRetry={vi.fn()}
      />
    )

    expect(screen.getByRole('status')).toHaveTextContent('v2.0.0')
    fireEvent.click(screen.getByRole('button', { name: '지금 재시작하여 설치' }))
    expect(onInstall).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: '나중에' }))
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })

  it('disables install button while isInstalling is true', () => {
    render(
      <UpdateBanner
        status={{ state: 'downloaded', version: '2.0.0', source: 'manual' }}
        isDismissed={false}
        isInstalling={true}
        onInstall={vi.fn()}
        onDismiss={vi.fn()}
        onRetry={vi.fn()}
      />
    )

    expect(screen.getByRole('button', { name: /설치 준비 중|지금 재시작하여 설치/ })).toBeDisabled()
  })

  it('renders all manual update states (checking, available, downloading, up-to-date, unsupported, error)', () => {
    const onDismiss = vi.fn()
    const onRetry = vi.fn()

    const { rerender } = render(
      <UpdateBanner
        status={{ state: 'checking', source: 'manual' }}
        isDismissed={false}
        isInstalling={false}
        onInstall={vi.fn()}
        onDismiss={onDismiss}
        onRetry={onRetry}
      />
    )
    expect(screen.getByRole('status')).toHaveTextContent('업데이트를 확인하는 중')

    rerender(
      <UpdateBanner
        status={{ state: 'available', version: '2.0.0', source: 'manual' }}
        isDismissed={false}
        isInstalling={false}
        onInstall={vi.fn()}
        onDismiss={onDismiss}
        onRetry={onRetry}
      />
    )
    expect(screen.getByRole('status')).toHaveTextContent('v2.0.0')

    rerender(
      <UpdateBanner
        status={{ state: 'downloading', version: '2.0.0', percent: 67.6, source: 'manual' }}
        isDismissed={false}
        isInstalling={false}
        onInstall={vi.fn()}
        onDismiss={onDismiss}
        onRetry={onRetry}
      />
    )
    expect(screen.getByRole('status')).toHaveTextContent('v2.0.0')
    expect(screen.getByRole('status')).toHaveTextContent('68%')
    const progress = screen.getByRole('progressbar', { name: '업데이트 다운로드 진행률' })
    expect(progress.tagName).toBe('PROGRESS')
    expect(progress).toHaveAttribute('max', '100')
    expect(progress).toHaveAttribute('value', '68')
    expect(progress.textContent).toBe('')

    rerender(
      <UpdateBanner
        status={{ state: 'up-to-date', currentVersion: '1.14.0', source: 'manual' }}
        isDismissed={false}
        isInstalling={false}
        onInstall={vi.fn()}
        onDismiss={onDismiss}
        onRetry={onRetry}
      />
    )
    expect(screen.getByRole('status')).toHaveTextContent('v1.14.0')
    expect(screen.getByRole('status')).toHaveTextContent('최신 버전')

    rerender(
      <UpdateBanner
        status={{ state: 'unsupported', reason: 'not-packaged', source: 'manual' }}
        isDismissed={false}
        isInstalling={false}
        onInstall={vi.fn()}
        onDismiss={onDismiss}
        onRetry={onRetry}
      />
    )
    expect(screen.getByRole('status')).toHaveTextContent('미패키징')

    rerender(
      <UpdateBanner
        status={{ state: 'error', message: 'timeout', source: 'manual' }}
        isDismissed={false}
        isInstalling={false}
        onInstall={vi.fn()}
        onDismiss={onDismiss}
        onRetry={onRetry}
      />
    )
    expect(screen.getByRole('alert')).toHaveTextContent('timeout')
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }))
    expect(onRetry).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: '닫기' }))
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })

  it('hides banner when isDismissed is true', () => {
    const { container } = render(
      <UpdateBanner
        status={{ state: 'downloaded', version: '2.0.0', source: 'auto' }}
        isDismissed={true}
        isInstalling={false}
        onInstall={vi.fn()}
        onDismiss={vi.fn()}
        onRetry={vi.fn()}
      />
    )
    expect(container.firstChild).toBeNull()
  })

  it('guards spinner animation with prefers-reduced-motion: no-preference', () => {
    const spinRuleMatch = themeCss.match(/\.update-banner-spin\s*\{[\s\S]*?\n\}/)
    expect(spinRuleMatch?.[0] ?? '').toContain('@media (prefers-reduced-motion: no-preference)')
  })
})
