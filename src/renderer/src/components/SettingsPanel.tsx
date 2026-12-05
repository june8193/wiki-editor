import { useId } from 'react'
import { ThemeMode } from '@shared/config'
import type { TerminalShellProfile } from '@shared/terminal'
import { ModalDialog } from './ModalDialog'

const GIT_AUTO_FETCH_INTERVAL_OPTIONS = [
  { value: 60_000, label: '1분' },
  { value: 180_000, label: '3분' },
  { value: 300_000, label: '5분' },
  { value: 600_000, label: '10분' },
  { value: 1_800_000, label: '30분' }
] as const

interface SettingsPanelProps {
  theme: ThemeMode
  autoSave: boolean
  gitAutoFetch: boolean
  gitAutoFetchIntervalMs: number
  autoCheckUpdates: boolean
  defaultTerminalProfile: string | null
  terminalProfiles: readonly TerminalShellProfile[]
  configPath: string
  isDismissDisabled?: boolean
  onToggleTheme: () => void
  onToggleAutoSave: () => void
  onToggleGitAutoFetch: () => void
  onChangeGitAutoFetchIntervalMs: (intervalMs: number) => void
  onToggleAutoCheckUpdates: () => void
  onChangeDefaultTerminalProfile: (profileId: string | null) => void
  onOpenConfigEditor: () => void
  onClose: () => void
}

export function SettingsPanel({
  theme,
  autoSave,
  gitAutoFetch,
  gitAutoFetchIntervalMs,
  autoCheckUpdates,
  defaultTerminalProfile,
  terminalProfiles,
  configPath,
  isDismissDisabled = false,
  onToggleTheme,
  onToggleAutoSave,
  onToggleGitAutoFetch,
  onChangeGitAutoFetchIntervalMs,
  onToggleAutoCheckUpdates,
  onChangeDefaultTerminalProfile,
  onOpenConfigEditor,
  onClose
}: SettingsPanelProps) {
  const gitAutoFetchIntervalId = useId()
  const nextThemeLabel = theme === 'light' ? '다크 모드로 전환' : '라이트 모드로 전환'
  const selectedProfileValue =
    defaultTerminalProfile && terminalProfiles.some((profile) => profile.id === defaultTerminalProfile)
      ? defaultTerminalProfile
      : ''
  const hasPresetInterval = GIT_AUTO_FETCH_INTERVAL_OPTIONS.some(
    (option) => option.value === gitAutoFetchIntervalMs
  )

  return (
    <ModalDialog
      backdropClassName="settings-modal-backdrop"
      dialogClassName="settings-modal"
      ariaLabel="전역 설정 패널"
      autoFocusDialog
      isDismissDisabled={isDismissDisabled}
      onClose={onClose}
    >
      <div className="settings-panel-header">
        <h2>전역 설정</h2>
        <button type="button" className="btn" onClick={onClose}>
          닫기
        </button>
      </div>

      <div className="settings-modal-body">
        <section className="settings-section">
          <h3 className="settings-section-title">화면 테마</h3>
          <p className="settings-description">현재 테마: {theme === 'light' ? '라이트' : '다크'}</p>
          <button type="button" className="btn" onClick={onToggleTheme}>
            {nextThemeLabel}
          </button>
        </section>

        <section className="settings-section">
          <h3 className="settings-section-title">문서 저장</h3>
          <label className="settings-toggle-row">
            <input type="checkbox" checked={autoSave} onChange={onToggleAutoSave} />
            <span>자동 저장 (Auto-save)</span>
          </label>
        </section>

        <section className="settings-section">
          <h3 className="settings-section-title">Git</h3>
          <label className="settings-toggle-row">
            <input type="checkbox" checked={gitAutoFetch} onChange={onToggleGitAutoFetch} />
            <span>주기적 Git Fetch</span>
          </label>
          <label htmlFor={gitAutoFetchIntervalId} className="settings-field-label">
            자동 Fetch 주기
          </label>
          <select
            id={gitAutoFetchIntervalId}
            className="settings-select"
            value={String(gitAutoFetchIntervalMs)}
            disabled={!gitAutoFetch}
            onChange={(event) => {
              const parsed = Number(event.target.value)
              if (Number.isFinite(parsed)) {
                onChangeGitAutoFetchIntervalMs(parsed)
              }
            }}
          >
            {!hasPresetInterval && (
              <option value={String(gitAutoFetchIntervalMs)}>
                사용자 지정 ({Math.round(gitAutoFetchIntervalMs / 1000)}초)
              </option>
            )}
            {GIT_AUTO_FETCH_INTERVAL_OPTIONS.map((option) => (
              <option key={option.value} value={String(option.value)}>
                {option.label}
              </option>
            ))}
          </select>
        </section>

        <section className="settings-section">
          <h3 className="settings-section-title">업데이트</h3>
          <label className="settings-toggle-row">
            <input
              type="checkbox"
              checked={autoCheckUpdates}
              onChange={onToggleAutoCheckUpdates}
            />
            <span>앱 시작 시 자동 업데이트 확인</span>
          </label>
        </section>

        <section className="settings-section">
          <h3 className="settings-section-title">터미널</h3>
          <label htmlFor="settings-default-terminal-profile" className="settings-field-label">
            기본 터미널 프로필
          </label>
          <select
            id="settings-default-terminal-profile"
            className="settings-select"
            value={selectedProfileValue}
            onChange={(event) => onChangeDefaultTerminalProfile(event.target.value || null)}
          >
            <option value="">자동 감지 (기본)</option>
            {terminalProfiles.map((profile) => (
              <option key={profile.id} value={profile.id}>
                {profile.label} ({profile.executable})
              </option>
            ))}
          </select>
        </section>

        <section className="settings-section">
          <h3 className="settings-section-title">전역 설정 파일 (config.json)</h3>
          <code className="config-path-box" data-testid="config-path">
            {configPath || '경로를 불러오는 중...'}
          </code>
          <button type="button" className="btn btn-primary" onClick={onOpenConfigEditor}>
            설정 파일 직접 열기
          </button>
        </section>
      </div>
    </ModalDialog>
  )
}
