import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Extracts the release notes body for a given version (`## [X.Y.Z]`) from CHANGELOG.md content.
 * Returns an empty string if the version is empty or not found.
 */
export function extractReleaseNotes(changelogContent, rawVersion) {
  const normalizedVersion = rawVersion.trim().replace(/^v/i, '')
  if (!normalizedVersion) {
    return ''
  }

  const lines = changelogContent.replace(/\r\n/g, '\n').split('\n')
  const headingPattern = new RegExp(`^## \\[${escapeRegExp(normalizedVersion)}\\](?:\\s|$)`)
  const nextSectionPattern = /^## \[/

  let capturing = false
  const collected = []

  for (const line of lines) {
    if (!capturing) {
      if (headingPattern.test(line)) {
        capturing = true
      }
      continue
    }

    if (nextSectionPattern.test(line)) {
      break
    }

    collected.push(line)
  }

  return collected.join('\n').trim()
}

function runCli(argv) {
  let version = ''
  let changelogPath = 'CHANGELOG.md'
  let outPath = ''

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--changelog' && i + 1 < argv.length) {
      changelogPath = argv[i + 1]
      i += 1
    } else if (arg === '--out' && i + 1 < argv.length) {
      outPath = argv[i + 1]
      i += 1
    } else if (!arg.startsWith('--') && !version) {
      version = arg
    }
  }

  if (!version) {
    console.error('Usage: node scripts/extract-release-notes.mjs <version> [--changelog path] [--out path]')
    process.exitCode = 1
    return
  }

  const content = readFileSync(resolve(process.cwd(), changelogPath), 'utf8')
  const notes = extractReleaseNotes(content, version)

  if (outPath) {
    writeFileSync(resolve(process.cwd(), outPath), notes, 'utf8')
  } else {
    process.stdout.write(notes)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runCli(process.argv.slice(2))
}
