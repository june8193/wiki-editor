import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { extractReleaseNotes } from '../../scripts/extract-release-notes.mjs'

const SAMPLE_CHANGELOG = `# Changelog

All notable changes are documented here.

---

## [1.2.0] - 2026-12-01

### Added
- New installer support
- Auto update banner

### Fixed
- Minor UI glitch

## [1.1.0] - 2026-11-15

### Added
- Initial release
`

describe('extractReleaseNotes', () => {
  it('extracts the section body for a matching version without including subsequent versions', () => {
    const notes = extractReleaseNotes(SAMPLE_CHANGELOG, '1.2.0')
    expect(notes).toBe(
      ['### Added', '- New installer support', '- Auto update banner', '', '### Fixed', '- Minor UI glitch'].join(
        '\n'
      )
    )
  })

  it('normalizes a leading v prefix in the version argument', () => {
    const notes = extractReleaseNotes(SAMPLE_CHANGELOG, 'v1.2.0')
    expect(notes).toContain('### Added')
    expect(notes).toContain('- New installer support')
  })

  it('extracts the final version section up to EOF', () => {
    const notes = extractReleaseNotes(SAMPLE_CHANGELOG, '1.1.0')
    expect(notes).toBe('### Added\n- Initial release')
  })

  it('handles CRLF line endings cleanly', () => {
    const crlfChangelog = SAMPLE_CHANGELOG.replace(/\n/g, '\r\n')
    const notes = extractReleaseNotes(crlfChangelog, '1.1.0')
    expect(notes).toBe('### Added\n- Initial release')
  })

  it('returns an empty string when the version section is missing or empty', () => {
    expect(extractReleaseNotes(SAMPLE_CHANGELOG, '9.9.9')).toBe('')
    expect(extractReleaseNotes(SAMPLE_CHANGELOG, '')).toBe('')
    expect(extractReleaseNotes(SAMPLE_CHANGELOG, '1.2')).toBe('')
  })

  it('extracts the current 1.14.0 section from the repository CHANGELOG.md', () => {
    const changelogPath = resolve(import.meta.dirname, '../../CHANGELOG.md')
    const content = readFileSync(changelogPath, 'utf8')
    const notes = extractReleaseNotes(content, 'v1.14.0')
    expect(notes).toContain('### Added')
    expect(notes).not.toContain('## [1.13.1]')
  })
})
