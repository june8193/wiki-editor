import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

interface PackageManifest {
  scripts?: Record<string, string>
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  build?: {
    npmRebuild?: boolean
    files?: string[]
    asarUnpack?: string[]
    win?: {
      target?: string
      icon?: string
    }
    nsis?: {
      oneClick?: boolean
      perMachine?: boolean
      allowToChangeInstallationDirectory?: boolean
      createDesktopShortcut?: boolean
      createStartMenuShortcut?: boolean
      shortcutName?: string
      artifactName?: string
    }
    publish?: {
      provider?: string
      owner?: string
      repo?: string
      releaseType?: string
    }
  }
}

describe('package.json Electron packaging configuration', () => {
  const packageJsonPath = resolve(import.meta.dirname, '../../package.json')
  const manifest = JSON.parse(readFileSync(packageJsonPath, 'utf8')) as PackageManifest

  it('restricts runtime dependencies to electron-updater and node-pty', () => {
    expect(Object.keys(manifest.dependencies ?? {}).sort()).toEqual([
      'electron-updater',
      'node-pty'
    ])
  })

  it('preserves --dir unpack script and defines Windows installer build script', () => {
    expect(manifest.scripts?.['build:unpack']).toBe('npm run build && electron-builder --dir')
    expect(manifest.scripts?.['build:win']).toBe('npm run build && electron-builder --win')
  })

  it('configures Windows NSIS installer wizard, shortcuts, artifact name, and GitHub publish', () => {
    expect(manifest.build?.npmRebuild).toBe(false)
    expect(manifest.build?.files).toEqual(['out/**/*', 'build/icon.png'])
    expect(manifest.build?.asarUnpack).toContain('node_modules/node-pty/**/*')
    expect(manifest.build?.win?.target).toBe('nsis')
    expect(manifest.build?.win?.icon).toBe('build/icon.ico')
    expect(manifest.build?.nsis).toEqual({
      oneClick: false,
      perMachine: false,
      allowToChangeInstallationDirectory: true,
      createDesktopShortcut: true,
      createStartMenuShortcut: true,
      shortcutName: 'Wiki Editor',
      artifactName: 'wiki-editor-Setup-${version}.${ext}'
    })
    expect(manifest.build?.publish).toEqual({
      provider: 'github',
      owner: 'june8193',
      repo: 'wiki-editor',
      releaseType: 'release'
    })
  })
})
