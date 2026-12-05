import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from './App'
import { createInMemoryWikiApi } from './test/inMemoryWikiHarness'

vi.mock('mermaid', async () => (await import('./test/appTestHelpers')).createMermaidMockState().module)

describe('Main window auto-update banner and Help menu integration', () => {
  let disposeHarness: (() => void) | undefined

  beforeEach(() => {
    vi.useRealTimers()
  })

  afterEach(() => {
    disposeHarness?.()
    disposeHarness = undefined
  })

  it('triggers manual update check from Help > 업데이트 확인... and shows all manual states', async () => {
    const user = userEvent.setup()
    const harness = createInMemoryWikiApi()
    disposeHarness = harness.dispose
    const checkForUpdatesSpy = vi
      .spyOn(harness.api.update, 'checkForUpdates')
      .mockImplementation(async () => {
        const next = { state: 'checking', source: 'manual' } as const
        harness.emitUpdateStatus(next)
        return next
      })
    window.wikiApi = harness.api

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('menuitem', { name: 'Help' })).toBeInTheDocument()
    })

    await user.click(screen.getByRole('menuitem', { name: 'Help' }))
    await user.click(screen.getByRole('menuitem', { name: '업데이트 확인...' }))

    expect(checkForUpdatesSpy).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('status')).toHaveTextContent('업데이트를 확인하는 중')

    await act(async () => {
      harness.emitUpdateStatus({
        state: 'downloading',
        version: '2.1.0',
        percent: 55,
        source: 'manual'
      })
    })
    expect(screen.getByRole('status')).toHaveTextContent('v2.1.0')
    expect(screen.getByRole('status')).toHaveTextContent('55%')

    await act(async () => {
      harness.emitUpdateStatus({
        state: 'up-to-date',
        currentVersion: '1.14.0',
        source: 'manual'
      })
    })
    expect(screen.getByRole('status')).toHaveTextContent('v1.14.0')
    expect(screen.getByRole('status')).toHaveTextContent('최신 버전')

    await act(async () => {
      harness.emitUpdateStatus({
        state: 'unsupported',
        reason: 'not-packaged',
        source: 'manual'
      })
    })
    expect(screen.getByRole('status')).toHaveTextContent('미패키징')
  })

  it('suppresses auto-check intermediate/error states and only shows banner when downloaded', async () => {
    const harness = createInMemoryWikiApi()
    disposeHarness = harness.dispose
    window.wikiApi = harness.api

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('menuitem', { name: 'Help' })).toBeInTheDocument()
    })

    for (const silentStatus of [
      { state: 'checking', source: 'auto' },
      { state: 'available', version: '2.1.0', source: 'auto' },
      { state: 'downloading', version: '2.1.0', percent: 30, source: 'auto' },
      { state: 'up-to-date', currentVersion: '1.14.0', source: 'auto' },
      { state: 'error', message: 'offline', source: 'auto' }
    ] as const) {
      await act(async () => {
        harness.emitUpdateStatus(silentStatus)
      })
      expect(document.querySelector('.update-banner')).toBeNull()
    }

    await act(async () => {
      harness.emitUpdateStatus({ state: 'downloaded', version: '2.1.0', source: 'auto' })
    })
    expect(screen.getByRole('status')).toHaveTextContent('v2.1.0')
    expect(screen.getByRole('button', { name: '지금 재시작하여 설치' })).toBeInTheDocument()
  })

  it('handles install, dismiss/reopen, and retry actions on the update banner', async () => {
    const user = userEvent.setup()
    const harness = createInMemoryWikiApi()
    disposeHarness = harness.dispose
    const quitAndInstallSpy = vi
      .spyOn(harness.api.update, 'quitAndInstall')
      .mockResolvedValue(false)
    const checkForUpdatesSpy = vi
      .spyOn(harness.api.update, 'checkForUpdates')
      .mockImplementation(async () => {
        const next = { state: 'checking', source: 'manual' } as const
        harness.emitUpdateStatus(next)
        return next
      })
    window.wikiApi = harness.api

    render(<App />)

    await act(async () => {
      harness.emitUpdateStatus({ state: 'downloaded', version: '2.1.0', source: 'auto' })
    })

    // Clicking install calls quitAndInstall; returning false keeps banner and re-enables button
    await user.click(screen.getByRole('button', { name: '지금 재시작하여 설치' }))
    expect(quitAndInstallSpy).toHaveBeenCalledTimes(1)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '지금 재시작하여 설치' })).toBeEnabled()
    })

    // Clicking 나중에 hides banner for current session
    await user.click(screen.getByRole('button', { name: '나중에' }))
    expect(document.querySelector('.update-banner')).toBeNull()

    // New error status re-shows banner and allows retry
    await act(async () => {
      harness.emitUpdateStatus({ state: 'error', message: 'network timeout', source: 'manual' })
    })
    expect(screen.getByRole('alert')).toHaveTextContent('network timeout')

    await user.click(screen.getByRole('button', { name: '다시 시도' }))
    expect(checkForUpdatesSpy).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('status')).toHaveTextContent('업데이트를 확인하는 중')
  })
})
