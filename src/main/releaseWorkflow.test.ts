import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

interface WorkflowStep {
  name?: string
  uses?: string
  run?: string
  if?: string
  shell?: string
  env?: Record<string, string>
}

interface WorkflowDocument {
  name?: string
  on?: {
    push?: {
      tags?: string[]
    }
  }
  permissions?: Record<string, string>
  jobs?: Record<
    string,
    {
      'runs-on'?: string
      steps?: WorkflowStep[]
    }
  >
}

describe('.github/workflows/release.yml contract', () => {
  const workflowPath = resolve(import.meta.dirname, '../../.github/workflows/release.yml')

  it('triggers on v* tags, grants contents:write, and runs on windows-latest', () => {
    const workflow = parse(readFileSync(workflowPath, 'utf8')) as WorkflowDocument

    expect(workflow.on?.push?.tags).toContain('v*')
    expect(workflow.permissions?.contents).toBe('write')

    const jobs = Object.values(workflow.jobs ?? {})
    expect(jobs.length).toBeGreaterThan(0)
    expect(jobs[0]['runs-on']).toBe('windows-latest')
  })

  it('runs typecheck, test, build, changelog extraction, pre-creates release, and publishes in order', () => {
    const workflow = parse(readFileSync(workflowPath, 'utf8')) as WorkflowDocument
    const steps = Object.values(workflow.jobs ?? {})[0]?.steps ?? []
    const runCommands = steps.map((step) => step.run ?? '').filter(Boolean)

    const ciIndex = runCommands.findIndex((cmd) => cmd.includes('npm ci'))
    const typecheckIndex = runCommands.findIndex((cmd) => cmd.includes('npm run typecheck'))
    const testIndex = runCommands.findIndex((cmd) => cmd.includes('npm test'))
    const buildIndex = runCommands.findIndex((cmd) => cmd.includes('npm run build'))
    const extractIndex = runCommands.findIndex((cmd) =>
      cmd.includes('scripts/extract-release-notes.mjs')
    )
    const ensureReleaseIndex = runCommands.findIndex(
      (cmd) => cmd.includes('gh release create') && cmd.includes('gh release edit')
    )
    const publishIndex = runCommands.findIndex((cmd) =>
      cmd.includes('electron-builder --win --publish always')
    )

    expect(ciIndex).toBeGreaterThanOrEqual(0)
    expect(typecheckIndex).toBeGreaterThan(ciIndex)
    expect(testIndex).toBeGreaterThan(typecheckIndex)
    expect(buildIndex).toBeGreaterThan(testIndex)
    expect(extractIndex).toBeGreaterThanOrEqual(0)
    expect(ensureReleaseIndex).toBeGreaterThan(extractIndex)
    expect(publishIndex).toBeGreaterThan(ensureReleaseIndex)

    const ensureReleaseStep = steps.find((step) =>
      (step.run ?? '').includes('gh release create')
    )
    expect(ensureReleaseStep?.env?.GH_TOKEN).toBe('${{ secrets.GITHUB_TOKEN }}')

    const publishStep = steps.find((step) =>
      (step.run ?? '').includes('electron-builder --win --publish always')
    )
    expect(publishStep?.env?.GH_TOKEN).toBe('${{ secrets.GITHUB_TOKEN }}')
  })
})
