import { describe, expect, it } from 'vitest'
import indexHtml from '../../index.html?raw'
import themeCss from './theme.css?raw'

function parseHexLuminance(hex: string): number {
  const n = Number.parseInt(hex.replace('#', ''), 16)
  const channels = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((value) => {
    const s = value / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
}

function getContrastRatio(foregroundHex: string, backgroundHex: string): number {
  const l1 = parseHexLuminance(foregroundHex)
  const l2 = parseHexLuminance(backgroundHex)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

function extractLightDarkPair(block: string, tokenName: string): [string, string] {
  const pattern = new RegExp(`${tokenName}:\\s*light-dark\\((#[0-9a-fA-F]{6}),\\s*(#[0-9a-fA-F]{6})\\)`)
  const match = block.match(pattern)
  if (!match) {
    throw new Error(`Expected light-dark hex pair for ${tokenName}`)
  }
  return [match[1], match[2]]
}

function extractRootBlock(css: string): string {
  return css.match(/:root\s*\{[^}]*\}/)?.[0] ?? ''
}

describe('theme color-scheme, light-dark() tokens, and browser UI theming', () => {
  it('declares <meta name="color-scheme" content="light dark"> in index.html', () => {
    expect(indexHtml).toMatch(/<meta\s+name="color-scheme"\s+content="light dark"\s*\/?>/)
  })

  it('consolidates light/dark color tokens into a single :root block with light-dark()', () => {
    const rootBlock = extractRootBlock(themeCss)
    const lightOverrideBlock = themeCss.match(/^\[data-theme='light'\]\s*\{[^}]*\}/m)?.[0] ?? ''
    const darkOverrideBlock = themeCss.match(/^\[data-theme='dark'\]\s*\{[^}]*\}/m)?.[0] ?? ''

    expect(rootBlock).toContain('color-scheme: light dark;')
    expect(rootBlock).toContain('--bg-app: light-dark(#f6f8fa, #0d1117);')
    expect(rootBlock).toContain('--git-status-added: light-dark(#1a7f37, #3fb950);')
    expect(rootBlock).toContain('--accent-color: light-dark(#0969da, #4493f8);')

    expect(lightOverrideBlock).toContain('color-scheme: light;')
    expect(lightOverrideBlock).not.toContain('--bg-app:')
    expect(darkOverrideBlock).toContain('color-scheme: dark;')
    expect(darkOverrideBlock).not.toContain('--bg-app:')
  })

  it('configures accent-color, scrollbar-width, and >= 3:1 contrast scrollbar-color on :root', () => {
    const rootBlock = extractRootBlock(themeCss)

    expect(rootBlock).toContain('accent-color: var(--accent-color);')
    expect(rootBlock).toContain('scrollbar-color: var(--scrollbar-thumb) var(--scrollbar-track);')
    expect(rootBlock).toContain('scrollbar-width: thin;')

    const [lightThumb, darkThumb] = extractLightDarkPair(rootBlock, '--scrollbar-thumb')
    const [lightTrack, darkTrack] = extractLightDarkPair(rootBlock, '--scrollbar-track')
    const [lightBgApp, darkBgApp] = extractLightDarkPair(rootBlock, '--bg-app')
    const [lightBgSurface, darkBgSurface] = extractLightDarkPair(rootBlock, '--bg-surface')

    expect(getContrastRatio(lightThumb, lightTrack)).toBeGreaterThanOrEqual(3)
    expect(getContrastRatio(lightThumb, lightBgApp)).toBeGreaterThanOrEqual(3)
    expect(getContrastRatio(lightThumb, lightBgSurface)).toBeGreaterThanOrEqual(3)
    expect(getContrastRatio(darkThumb, darkTrack)).toBeGreaterThanOrEqual(3)
    expect(getContrastRatio(darkThumb, darkBgApp)).toBeGreaterThanOrEqual(3)
    expect(getContrastRatio(darkThumb, darkBgSurface)).toBeGreaterThanOrEqual(3)
  })
})

describe('native <dialog> modal styles', () => {
  it('applies overscroll-behavior: contain to dialog:modal and dialog::backdrop with overflow: hidden', () => {
    const dialogModalBlock = themeCss.match(/dialog:modal\s*\{[^}]*\}/)?.[0] ?? ''
    const dialogBackdropBlock = themeCss.match(/dialog::backdrop\s*\{[^}]*\}/)?.[0] ?? ''

    expect(dialogModalBlock).toContain('overscroll-behavior: contain;')
    expect(dialogBackdropBlock).toContain('overflow: hidden;')
    expect(dialogBackdropBlock).toContain('overscroll-behavior: contain;')
  })

  it('removes manual modal backdrop z-index stacking rules and scopes flex display to [open]', () => {
    expect(themeCss).not.toMatch(/\.modal-backdrop\b/)
    expect(themeCss).not.toMatch(/\.settings-modal-backdrop\b/)
    expect(themeCss).not.toMatch(/\.manual-modal-backdrop\b/)
    expect(themeCss).not.toMatch(/\.schema-modal-backdrop\b/)
    expect(themeCss).not.toMatch(/\.symbol-palette-backdrop\b/)

    expect(themeCss).toMatch(/\.settings-modal\[open\]\s*\{[^}]*display:\s*flex;/)
    expect(themeCss).toMatch(/\.manual-modal\[open\]\s*\{[^}]*display:\s*flex;/)
    expect(themeCss).toMatch(/\.schema-modal\[open\]\s*\{[^}]*display:\s*flex;/)
    expect(themeCss).toMatch(/\.symbol-palette-dialog\[open\]\s*\{[^}]*display:\s*flex;/)
  })
})

describe('native popover and CSS Anchor Positioning menu styles', () => {
  it('defines centralized anchor positioning with flip fallbacks and 0x0 point anchor', () => {
    expect(themeCss).toMatch(/\.popover-point-anchor\s*\{[^}]*position:\s*fixed;[^}]*inline-size:\s*0;[^}]*block-size:\s*0;/)
    expect(themeCss).toMatch(
      /\[popover\]\.anchored-popover\s*\{[^}]*position-area:\s*block-end span-inline-end;[^}]*position-try-fallbacks:\s*flip-block, flip-inline, flip-block flip-inline;/
    )
    expect(themeCss).toMatch(
      /\[popover\]\.anchored-popover--block-end-end\s*\{[^}]*position-area:\s*block-end span-inline-start;/
    )
  })

  it('removes manual z-index stacking from migrated menus and popovers', () => {
    const migratedSelectors = [
      '.app-titlebar-dropdown',
      '.tree-context-menu',
      '.editor-encoding-menu',
      '.code-block-language-popover',
      '.git-auto-fetch-popover',
      '.search-filter-popover',
      '.compare-ref-popover',
      '.terminal-profile-menu',
      '.symbol-candidate-popover',
      '.symbol-not-found-tooltip'
    ]

    for (const selector of migratedSelectors) {
      const escaped = selector.replace('.', '\\.')
      const block = themeCss.match(new RegExp(`^${escaped}\\s*\\{[^}]*\\}`, 'm'))?.[0]
      expect(block, `Expected rule block for ${selector}`).toBeDefined()
      expect(block, `${selector} should not declare manual z-index`).not.toMatch(/z-index\s*:/)
    }
  })

  it('disables transition when switching between open application menubar popovers without cancelling initial open', () => {
    expect(themeCss).toMatch(/\.app-titlebar-dropdown\[data-instant-switch\]\s*\{[^}]*transition:\s*none;/)
    expect(themeCss).not.toMatch(
      /\[role='menubar'\]:has\(\.app-titlebar-dropdown:popover-open\)\s+\.app-titlebar-dropdown/
    )
  })
})
