import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_APP_CONFIG } from '@shared/config'
import { SettingsPanel } from './SettingsPanel'

describe('SettingsPanel', () => {
  it('renders snapshot values and emits unified ConfigPatch updates for all settings controls', () => {
    const onUpdateConfig = vi.fn()

    render(
      <SettingsPanel
        configSnapshot={{
          config: {
            ...DEFAULT_APP_CONFIG,
            theme: 'light',
            autoSave: false,
            gitAutoFetch: true,
            gitAutoFetchIntervalMs: 180_000,
            autoCheckUpdates: true,
            defaultTerminalProfile: null
          },
          configPath: 'C:\\wiki\\config.json'
        }}
        terminalProfiles={[
          { id: 'cmd', label: 'Command Prompt', executable: 'cmd.exe', args: [], isDefault: false }
        ]}
        onUpdateConfig={onUpdateConfig}
        onOpenConfigEditor={vi.fn()}
        onClose={vi.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: '다크 모드로 전환' }))
    expect(onUpdateConfig).toHaveBeenLastCalledWith({ theme: 'dark' })

    fireEvent.click(screen.getByRole('checkbox', { name: '자동 저장 (Auto-save)' }))
    expect(onUpdateConfig).toHaveBeenLastCalledWith({ autoSave: true })

    fireEvent.click(screen.getByRole('checkbox', { name: '주기적 Git Fetch' }))
    expect(onUpdateConfig).toHaveBeenLastCalledWith({ gitAutoFetch: false })

    fireEvent.change(screen.getByLabelText('자동 Fetch 주기'), { target: { value: '60000' } })
    expect(onUpdateConfig).toHaveBeenLastCalledWith({ gitAutoFetchIntervalMs: 60_000 })

    const autoCheckUpdates = screen.getByRole('checkbox', {
      name: '앱 시작 시 자동 업데이트 확인'
    })
    expect(autoCheckUpdates).toBeChecked()
    fireEvent.click(autoCheckUpdates)
    expect(onUpdateConfig).toHaveBeenLastCalledWith({ autoCheckUpdates: false })

    fireEvent.change(screen.getByLabelText('기본 터미널 프로필'), { target: { value: 'cmd' } })
    expect(onUpdateConfig).toHaveBeenLastCalledWith({ defaultTerminalProfile: 'cmd' })

    expect(screen.getByTestId('config-path')).toHaveTextContent('C:\\wiki\\config.json')
  })
})
