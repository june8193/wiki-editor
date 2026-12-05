import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { SettingsPanel } from './SettingsPanel'

describe('SettingsPanel', () => {
  it('renders autoCheckUpdates toggle and invokes onToggleAutoCheckUpdates on change', () => {
    const onToggleAutoCheckUpdates = vi.fn()

    render(
      <SettingsPanel
        theme="light"
        autoSave={false}
        gitAutoFetch={true}
        gitAutoFetchIntervalMs={180_000}
        autoCheckUpdates={true}
        defaultTerminalProfile={null}
        terminalProfiles={[]}
        configPath="C:\\wiki\\config.json"
        onToggleTheme={vi.fn()}
        onToggleAutoSave={vi.fn()}
        onToggleGitAutoFetch={vi.fn()}
        onChangeGitAutoFetchIntervalMs={vi.fn()}
        onToggleAutoCheckUpdates={onToggleAutoCheckUpdates}
        onChangeDefaultTerminalProfile={vi.fn()}
        onOpenConfigEditor={vi.fn()}
        onClose={vi.fn()}
      />
    )

    const checkbox = screen.getByRole('checkbox', { name: '앱 시작 시 자동 업데이트 확인' })
    expect(checkbox).toBeChecked()

    fireEvent.click(checkbox)
    expect(onToggleAutoCheckUpdates).toHaveBeenCalledTimes(1)
  })
})
