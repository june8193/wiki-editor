import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ActivityBar } from './ActivityBar'

describe('ActivityBar', () => {
  it('renders the top-right remote incoming indicator and tooltip on the Git button when gitBehindCount > 0 alongside the changed count badge', () => {
    render(
      <ActivityBar
        activeView="explorer"
        isCollapsed={false}
        gitChangedCount={4}
        gitBehindCount={3}
        onSelectView={vi.fn()}
      />
    )

    const gitButton = screen.getByRole('button', { name: 'Git' })
    expect(gitButton).toHaveAttribute('title', 'Git · 원격 커밋 ↓3')
    expect(gitButton).toHaveAccessibleDescription('원격 커밋 ↓3')

    const changedBadge = gitButton.querySelector('.activity-bar-badge')
    expect(changedBadge).not.toBeNull()
    expect(changedBadge).toHaveTextContent('4')

    const remoteIndicator = gitButton.querySelector('.activity-bar-remote-indicator')
    expect(remoteIndicator).not.toBeNull()
    expect(remoteIndicator).toHaveTextContent('↓')
    expect(remoteIndicator).not.toBe(changedBadge)

    expect(screen.getByRole('button', { name: '탐색기' }).querySelector('.activity-bar-remote-indicator')).toBeNull()
  })

  it('hides the remote incoming indicator and remote description when gitBehindCount is 0 or omitted', () => {
    const { rerender } = render(
      <ActivityBar
        activeView="git"
        isCollapsed={false}
        gitChangedCount={2}
        gitBehindCount={0}
        onSelectView={vi.fn()}
      />
    )

    const gitButton = screen.getByRole('button', { name: 'Git' })
    expect(gitButton).toHaveAttribute('title', 'Git')
    expect(gitButton).not.toHaveAttribute('aria-description')
    expect(gitButton.querySelector('.activity-bar-remote-indicator')).toBeNull()
    expect(gitButton.querySelector('.activity-bar-badge')).toHaveTextContent('2')

    rerender(
      <ActivityBar
        activeView="git"
        isCollapsed={false}
        gitChangedCount={0}
        onSelectView={vi.fn()}
      />
    )

    expect(gitButton).toHaveAttribute('title', 'Git')
    expect(gitButton).not.toHaveAttribute('aria-description')
    expect(gitButton.querySelector('.activity-bar-remote-indicator')).toBeNull()
    expect(gitButton.querySelector('.activity-bar-badge')).toBeNull()
  })
})
