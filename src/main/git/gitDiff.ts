import { spawn } from 'node:child_process'
import { open, realpath, stat } from 'node:fs/promises'
import { relative, resolve } from 'node:path'
import type { TextEncoding } from '@shared/encoding'
import {
  GIT_DIFF_MAX_BYTES,
  GIT_EMPTY_TREE_HASH,
  type GitChangedFile,
  type GitCompareMode,
  type GitDiffDocumentContents,
  type GitDiffRequest,
  type GitFileDiff
} from '@shared/git'
import { decodeTextAuto, truncateBufferAtCharBoundary } from '../encoding/textEncoding'
import { hasBlockedPathSegment, isMissingPathError, isPathInsideRoot } from '../fs/pathSecurity'
import { IGNORED_ENTRY_NAMES } from '../workspace/WorkspaceFsService'
import {
  assertValidGitCompareMode,
  assertValidGitCompareRef,
  buildCompareDiffRange
} from './gitCompare'
import { assertValidGitHash } from './gitObjectParsing'
import { assertValidStashRef } from './gitStash'

export interface GitBufferResult {
  buffer: Buffer
  truncated: boolean
  hasNullByte: boolean
}

export interface DecodedGitBlobResult {
  content: string
  encoding: TextEncoding
  isBinary: boolean
  isTruncated: boolean
}

/**
 * Applies null-byte binary detection, byte-capped char-boundary truncation,
 * and strict UTF-8 / EUC-KR auto-decoding to a raw Git blob or file buffer.
 */
export function decodeCappedGitBlob(
  result: GitBufferResult,
  maxBytes: number = GIT_DIFF_MAX_BYTES
): DecodedGitBlobResult {
  if (result.hasNullByte || result.buffer.includes(0)) {
    return {
      content: '',
      encoding: 'utf-8',
      isBinary: true,
      isTruncated: false
    }
  }
  const isTruncated = result.truncated || result.buffer.byteLength > maxBytes
  const bounded = truncateBufferAtCharBoundary(result.buffer, maxBytes, 'auto')
  const { content, encoding } = decodeTextAuto(bounded)
  return {
    content,
    encoding,
    isBinary: false,
    isTruncated
  }
}

/**
 * Reads a Git object blob via `git cat-file -p` with a hard byte cap and decodes it
 * through the shared binary-guard, truncation, and encoding auto-detection pipeline.
 */
export async function readCatFileBlobDecoded(
  repoRoot: string,
  objectSpec: string,
  execOptions: GitDiffExecOptions,
  maxBytes: number = GIT_DIFF_MAX_BYTES
): Promise<DecodedGitBlobResult> {
  const result = await execGitStdoutCapped({
    cwd: repoRoot,
    args: ['cat-file', '-p', objectSpec],
    execOptions,
    maxBytes
  })
  return decodeCappedGitBlob(result, maxBytes)
}

export interface GitDiffExecOptions {
  env: NodeJS.ProcessEnv
  timeoutMs: number
  onFailureMeta?: (error: unknown, cwd: string, args: string[]) => void
}

export interface GitDiffExecArgs {
  cwd: string
  args: readonly string[]
  execOptions: GitDiffExecOptions
  maxBytes?: number
  signal?: AbortSignal
}

function truncateUnifiedPatchBuffer(
  buffer: Buffer,
  maxBytes: number = GIT_DIFF_MAX_BYTES
): Buffer {
  if (buffer.byteLength <= maxBytes) {
    return buffer
  }
  const lastNewline = buffer.lastIndexOf(0x0a, maxBytes - 1)
  const lineStart = lastNewline >= 0 ? lastNewline + 1 : 0
  const boundaryLine = truncateBufferAtCharBoundary(
    buffer.subarray(lineStart),
    maxBytes - lineStart,
    'auto'
  )
  return buffer.subarray(0, lineStart + boundaryLine.byteLength)
}

function decodePatchLinesAuto(buffer: Buffer): string {
  const lines: string[] = []
  let start = 0
  while (start <= buffer.byteLength) {
    const nlIndex = buffer.indexOf(0x0a, start)
    const end = nlIndex === -1 ? buffer.byteLength : nlIndex
    lines.push(decodeTextAuto(buffer.subarray(start, end)).content)
    if (nlIndex === -1) {
      break
    }
    start = nlIndex + 1
  }
  return lines.join('\n')
}

export function isGitBinaryPatchOutput(patchText: string, hasNullByte: boolean): boolean {
  if (hasNullByte) {
    return true
  }
  let inHunk = false
  for (const rawLine of patchText.split('\n')) {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine
    if (line.startsWith('diff --git ')) {
      inHunk = false
      continue
    }
    if (!inHunk && (line.startsWith('@@ ') || line.startsWith('@@@ '))) {
      inHunk = true
      continue
    }
    if (!inHunk && /^Binary files .+ and .+ differ$/.test(line)) {
      return true
    }
  }
  return false
}

export async function inspectTargetFileState(
  repoRoot: string,
  workspaceRealRoot: string,
  safeRelativePath: string
): Promise<{ existsOnDisk: boolean; existsInWorkspace: boolean }> {
  const candidate = resolve(repoRoot, safeRelativePath)
  try {
    const stats = await stat(candidate)
    if (!stats.isFile()) {
      return { existsOnDisk: false, existsInWorkspace: false }
    }
    const realCandidate = await realpath(candidate)
    const existsInWorkspace =
      isPathInsideRoot(workspaceRealRoot, candidate) &&
      isPathInsideRoot(workspaceRealRoot, realCandidate) &&
      !hasBlockedPathSegment(relative(workspaceRealRoot, realCandidate), IGNORED_ENTRY_NAMES)
    return { existsOnDisk: true, existsInWorkspace }
  } catch (error) {
    if (isMissingPathError(error)) {
      return { existsOnDisk: false, existsInWorkspace: false }
    }
    throw error
  }
}

export interface SpawnGitStreamArgs {
  cwd: string
  args: readonly string[]
  execOptions: GitDiffExecOptions
  signal?: AbortSignal
  onStdout: (chunk: Buffer, stopEarly: () => void) => void
  onClose?: () => void
  acceptExitCode?: (code: number | null, stderr: string) => boolean
}

/**
 * Spawns a `git` child process with bounded stderr collection, timeout, and `AbortSignal` support.
 */
export async function spawnGitStdoutStream({
  cwd,
  args,
  execOptions,
  signal,
  onStdout,
  onClose,
  acceptExitCode
}: SpawnGitStreamArgs): Promise<{ aborted: boolean; stoppedEarly: boolean }> {
  const { env, timeoutMs, onFailureMeta } = execOptions
  return new Promise((resolvePromise, rejectPromise) => {
    if (signal?.aborted) {
      resolvePromise({ aborted: true, stoppedEarly: false })
      return
    }

    const child = spawn('git', [...args], {
      cwd,
      env,
      windowsHide: true
    })

    let stoppedEarly = false
    let timedOut = false
    let aborted = false
    let settled = false
    const stderrChunks: Buffer[] = []
    let stderrBytes = 0
    const MAX_STDERR_BYTES = 16 * 1024

    const stopEarly = (): void => {
      if (!stoppedEarly) {
        stoppedEarly = true
        child.kill()
      }
    }

    const onAbort = (): void => {
      aborted = true
      child.kill()
    }
    signal?.addEventListener('abort', onAbort, { once: true })

    const cleanupListeners = (): void => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }

    const timer = setTimeout(() => {
      timedOut = true
      child.kill()
    }, timeoutMs)

    const finishError = (err: unknown): void => {
      if (settled) return
      settled = true
      cleanupListeners()
      onFailureMeta?.(err, cwd, [...args])
      rejectPromise(err)
    }

    child.on('error', finishError)

    child.stdout.on('data', (chunk: Buffer) => {
      if (settled || stoppedEarly || aborted) return
      onStdout(chunk, stopEarly)
    })

    child.stderr.on('data', (chunk: Buffer) => {
      if (stderrBytes >= MAX_STDERR_BYTES) return
      const slice = chunk.subarray(0, MAX_STDERR_BYTES - stderrBytes)
      stderrChunks.push(slice)
      stderrBytes += slice.length
    })

    child.on('close', (code, execSignal) => {
      if (settled) return
      cleanupListeners()
      onClose?.()

      if (aborted) {
        settled = true
        resolvePromise({ aborted: true, stoppedEarly })
        return
      }

      if (stoppedEarly) {
        settled = true
        resolvePromise({ aborted: false, stoppedEarly: true })
        return
      }

      const stderr = Buffer.concat(stderrChunks, stderrBytes).toString('utf8')
      if (timedOut) {
        finishError(
          Object.assign(new Error(`Git command timed out after ${timeoutMs}ms`), {
            killed: true,
            signal: execSignal ?? undefined,
            stderr
          })
        )
        return
      }

      const ok = acceptExitCode ? acceptExitCode(code, stderr) : code === 0
      if (!ok) {
        finishError(
          Object.assign(new Error(`Git command failed with exit code ${code ?? 'unknown'}`), {
            code: code ?? undefined,
            signal: execSignal ?? undefined,
            stderr
          })
        )
        return
      }

      settled = true
      resolvePromise({ aborted: false, stoppedEarly: false })
    })
  })
}

export async function execGitStdoutCapped({
  cwd,
  args,
  execOptions,
  maxBytes = GIT_DIFF_MAX_BYTES,
  signal
}: GitDiffExecArgs): Promise<GitBufferResult> {
  const stdoutChunks: Buffer[] = []
  let collectedBytes = 0
  let hasNullByte = false

  const { aborted, stoppedEarly } = await spawnGitStdoutStream({
    cwd,
    args,
    execOptions,
    signal,
    onStdout: (chunk, stopEarly) => {
      if (chunk.includes(0)) {
        hasNullByte = true
      }
      const remaining = maxBytes + 1 - collectedBytes
      if (chunk.length >= remaining) {
        if (remaining > 0) {
          stdoutChunks.push(chunk.subarray(0, remaining))
          collectedBytes += remaining
        }
        stopEarly()
        return
      }
      stdoutChunks.push(chunk)
      collectedBytes += chunk.length
    }
  })

  if (aborted) {
    throw Object.assign(new Error('Aborted'), { name: 'AbortError' })
  }

  return {
    buffer: Buffer.concat(stdoutChunks, collectedBytes),
    truncated: stoppedEarly,
    hasNullByte
  }
}

function buildUntrackedUnifiedPatch(safePath: string, text: string): string {
  if (text.length === 0) {
    return ''
  }

  const normalized = text.replace(/\r\n/g, '\n')
  const hasTrailingNewline = normalized.endsWith('\n')
  const bodyLines = (hasTrailingNewline ? normalized.slice(0, -1) : normalized).split('\n')
  const header = [
    `diff --git a/${safePath} b/${safePath}`,
    'new file mode 100644',
    '--- /dev/null',
    `+++ b/${safePath}`,
    `@@ -0,0 +1,${bodyLines.length} @@`
  ]
  const patchLines = [...header, ...bodyLines.map((line) => `+${line}`)]
  if (!hasTrailingNewline) {
    patchLines.push('\\ No newline at end of file')
  }
  return `${patchLines.join('\n')}\n`
}

function buildUntrackedBlobDiffResult(
  safePath: string,
  result: GitBufferResult,
  existsInWorkspace: boolean
): GitFileDiff {
  const decoded = decodeCappedGitBlob(result)
  if (decoded.isBinary) {
    return {
      path: safePath,
      status: '?',
      isBinary: true,
      isTruncated: false,
      existsInWorkspace,
      rawPatch: ''
    }
  }

  const fullPatch = buildUntrackedUnifiedPatch(safePath, decoded.content)
  const patchBuffer = Buffer.from(fullPatch, 'utf8')
  const patchExceeded = patchBuffer.byteLength > GIT_DIFF_MAX_BYTES
  const boundedPatch = truncateBufferAtCharBoundary(
    patchBuffer,
    GIT_DIFF_MAX_BYTES,
    'utf-8'
  ).toString('utf8')

  return {
    path: safePath,
    status: '?',
    isBinary: false,
    isTruncated: decoded.isTruncated || patchExceeded,
    existsInWorkspace,
    rawPatch: boundedPatch
  }
}

async function readWorkingTreeFileCapped(
  repoRoot: string,
  safePath: string
): Promise<GitBufferResult> {
  const handle = await open(resolve(repoRoot, safePath), 'r')
  let totalRead = 0
  const buffer = Buffer.allocUnsafe(GIT_DIFF_MAX_BYTES + 1)
  try {
    while (totalRead < buffer.length) {
      const { bytesRead } = await handle.read(buffer, totalRead, buffer.length - totalRead, totalRead)
      if (bytesRead === 0) break
      totalRead += bytesRead
    }
  } finally {
    await handle.close()
  }

  const sliced = buffer.subarray(0, totalRead)
  return {
    buffer: sliced,
    truncated: totalRead > GIT_DIFF_MAX_BYTES,
    hasNullByte: sliced.includes(0)
  }
}

async function readUntrackedFileDiff(
  repoRoot: string,
  safePath: string,
  existsOnDisk: boolean,
  existsInWorkspace: boolean
): Promise<GitFileDiff> {
  if (!existsOnDisk) {
    return {
      path: safePath,
      status: '?',
      isBinary: false,
      isTruncated: false,
      existsInWorkspace: false,
      rawPatch: ''
    }
  }

  const fileResult = await readWorkingTreeFileCapped(repoRoot, safePath)
  return buildUntrackedBlobDiffResult(safePath, fileResult, existsInWorkspace)
}

async function readStashUntrackedFileDiff(
  repoRoot: string,
  validatedStashHash: string,
  safePath: string,
  existsInWorkspace: boolean,
  execOptions: GitDiffExecOptions
): Promise<GitFileDiff> {
  const result = await execGitStdoutCapped({
    cwd: repoRoot,
    args: ['cat-file', '-p', `${validatedStashHash}^3:${safePath}`],
    execOptions
  })
  return buildUntrackedBlobDiffResult(safePath, result, existsInWorkspace)
}

export type ValidatedGitDiffTarget =
  | { kind: 'staged' }
  | { kind: 'unstaged'; isUntracked: boolean }
  | { kind: 'commit'; commitHash: string }
  | { kind: 'stash'; stashRef: string; stashHash: string; isUntracked: boolean }
  | {
      kind: 'branch-compare'
      baseRef: string
      compareRef: string
      mode: GitCompareMode
      mergeBaseHash?: string | null
    }

/**
 * Validates target identifiers on a GitDiffRequest once before resolving repository paths.
 */
export function validateGitDiffTarget(request: GitDiffRequest): ValidatedGitDiffTarget {
  if (!request || typeof request !== 'object') {
    throw new Error('유효하지 않은 Diff 요청 형식입니다.')
  }
  switch (request.kind) {
    case 'staged':
      return { kind: 'staged' }
    case 'unstaged':
      return { kind: 'unstaged', isUntracked: request.status === '?' }
    case 'commit':
      return { kind: 'commit', commitHash: assertValidGitHash(request.commitHash, '커밋') }
    case 'stash':
      const stashRef = assertValidStashRef(request.stashRef)
      return {
        kind: 'stash',
        stashRef,
        stashHash: assertValidGitHash(request.stashHash, 'Stash'),
        isUntracked: request.status === '?'
      }
    case 'branch-compare': {
      const mergeBaseHash =
        request.mergeBaseHash === undefined
          ? undefined
          : request.mergeBaseHash === null
            ? null
            : assertValidGitHash(request.mergeBaseHash, '공통 조상')
      return {
        kind: 'branch-compare',
        baseRef: assertValidGitCompareRef(request.baseRef, '기준 Ref'),
        compareRef: assertValidGitCompareRef(request.compareRef, '비교 Ref'),
        mode: assertValidGitCompareMode(request.mode),
        ...(mergeBaseHash !== undefined ? { mergeBaseHash } : {})
      }
    }
    default:
      throw new Error('유효하지 않은 Diff 요청 형식입니다.')
  }
}

export interface ComputeGitDiffOptions {
  repoRoot: string
  workspaceRealRoot: string
  target: ValidatedGitDiffTarget
  status: GitChangedFile['status']
  safePath: string
  safeOrigPath?: string
  hasHeadCommit: boolean
  execOptions: GitDiffExecOptions
}

export async function computeGitDiff({
  repoRoot,
  workspaceRealRoot,
  target,
  status,
  safePath,
  safeOrigPath,
  hasHeadCommit,
  execOptions
}: ComputeGitDiffOptions): Promise<GitFileDiff> {
  const { existsOnDisk, existsInWorkspace } = await inspectTargetFileState(
    repoRoot,
    workspaceRealRoot,
    safePath
  )

  const pathArgs = safeOrigPath ? [safeOrigPath, safePath] : [safePath]
  let gitArgs: string[]

  switch (target.kind) {
    case 'staged': {
      const baseTree = hasHeadCommit ? 'HEAD' : GIT_EMPTY_TREE_HASH
      gitArgs = [
        '-c',
        'core.quotePath=false',
        'diff',
        '--cached',
        '-M',
        '--find-renames',
        '--unified=3',
        baseTree,
        '--',
        ...pathArgs
      ]
      break
    }
    case 'unstaged': {
      if (target.isUntracked) {
        return readUntrackedFileDiff(repoRoot, safePath, existsOnDisk, existsInWorkspace)
      }
      gitArgs = ['-c', 'core.quotePath=false', 'diff', '--unified=3', '--', ...pathArgs]
      break
    }
    case 'commit': {
      gitArgs = [
        '-c',
        'core.quotePath=false',
        'show',
        '--first-parent',
        '-m',
        '--root',
        '-M',
        '--format=',
        '--unified=3',
        `${target.commitHash}^{commit}`,
        '--',
        ...pathArgs
      ]
      break
    }
    case 'stash': {
      if (target.isUntracked) {
        return readStashUntrackedFileDiff(
          repoRoot,
          target.stashHash,
          safePath,
          existsInWorkspace,
          execOptions
        )
      }
      gitArgs = [
        '-c',
        'core.quotePath=false',
        'diff',
        '-M',
        '--find-renames',
        '--unified=3',
        `${target.stashHash}^1`,
        target.stashHash,
        '--',
        ...pathArgs
      ]
      break
    }
    case 'branch-compare': {
      const diffRange = buildCompareDiffRange(
        target.baseRef,
        target.compareRef,
        target.mode,
        target.mergeBaseHash
      )
      gitArgs = [
        '-c',
        'core.quotePath=false',
        'diff',
        '-M',
        '--find-renames',
        '--unified=3',
        diffRange,
        '--',
        ...pathArgs
      ]
      break
    }
  }

  const { buffer, truncated, hasNullByte } = await execGitStdoutCapped({
    cwd: repoRoot,
    args: gitArgs,
    execOptions
  })

  const byteLimitExceeded = buffer.byteLength > GIT_DIFF_MAX_BYTES
  const boundedBuffer = truncateUnifiedPatchBuffer(buffer, GIT_DIFF_MAX_BYTES)
  const boundedPatch = decodePatchLinesAuto(boundedBuffer)
  const isBinary = isGitBinaryPatchOutput(boundedPatch, hasNullByte)
  if (isBinary) {
    return {
      path: safePath,
      ...(safeOrigPath ? { origPath: safeOrigPath } : {}),
      status,
      isBinary: true,
      isTruncated: false,
      existsInWorkspace,
      rawPatch: ''
    }
  }

  return {
    path: safePath,
    ...(safeOrigPath ? { origPath: safeOrigPath } : {}),
    status,
    isBinary: false,
    isTruncated: truncated || byteLimitExceeded,
    existsInWorkspace,
    rawPatch: boundedPatch
  }
}

export async function computeGitDiffContents({
  repoRoot,
  workspaceRealRoot,
  target,
  status,
  safePath,
  safeOrigPath,
  hasHeadCommit,
  execOptions
}: ComputeGitDiffOptions): Promise<GitDiffDocumentContents> {
  const oldPath = safeOrigPath ?? safePath
  let oldLabel: string
  let newLabel: string
  let oldPromise: Promise<DecodedGitBlobResult | null>
  let newPromise: Promise<DecodedGitBlobResult | null>

  switch (target.kind) {
    case 'staged': {
      oldLabel = 'HEAD'
      newLabel = 'Staged'
      oldPromise =
        !hasHeadCommit || status === 'A'
          ? Promise.resolve(null)
          : readCatFileBlobDecoded(repoRoot, `HEAD:${oldPath}`, execOptions)
      newPromise =
        status === 'D'
          ? Promise.resolve(null)
          : readCatFileBlobDecoded(repoRoot, `:${safePath}`, execOptions)
      break
    }
    case 'unstaged': {
      oldLabel = target.isUntracked ? '없음' : 'Staged'
      newLabel = 'Working Tree'
      oldPromise =
        target.isUntracked || status === 'A'
          ? Promise.resolve(null)
          : readCatFileBlobDecoded(repoRoot, `:${oldPath}`, execOptions)
      newPromise =
        status === 'D'
          ? Promise.resolve(null)
          : inspectTargetFileState(repoRoot, workspaceRealRoot, safePath).then(
              async ({ existsOnDisk }) =>
                existsOnDisk
                  ? decodeCappedGitBlob(await readWorkingTreeFileCapped(repoRoot, safePath))
                  : null
            )
      break
    }
    case 'commit': {
      const shortHash = target.commitHash.slice(0, 7)
      oldLabel = `${shortHash}^`
      newLabel = shortHash
      oldPromise =
        status === 'A'
          ? Promise.resolve(null)
          : readCatFileBlobDecoded(repoRoot, `${target.commitHash}^:${oldPath}`, execOptions)
      newPromise =
        status === 'D'
          ? Promise.resolve(null)
          : readCatFileBlobDecoded(repoRoot, `${target.commitHash}:${safePath}`, execOptions)
      break
    }
    case 'stash': {
      oldLabel = target.isUntracked ? '없음' : `${target.stashRef}^1`
      newLabel = target.stashRef
      oldPromise =
        target.isUntracked || status === 'A'
          ? Promise.resolve(null)
          : readCatFileBlobDecoded(repoRoot, `${target.stashHash}^1:${oldPath}`, execOptions)
      newPromise =
        status === 'D'
          ? Promise.resolve(null)
          : readCatFileBlobDecoded(
              repoRoot,
              target.isUntracked
                ? `${target.stashHash}^3:${safePath}`
                : `${target.stashHash}:${safePath}`,
              execOptions
            )
      break
    }
    case 'branch-compare': {
      const baseTreeRef =
        target.mode === 'three-dot' ? (target.mergeBaseHash ?? target.baseRef) : target.baseRef
      oldLabel = target.baseRef
      newLabel = target.compareRef
      oldPromise =
        status === 'A'
          ? Promise.resolve(null)
          : readCatFileBlobDecoded(repoRoot, `${baseTreeRef}:${oldPath}`, execOptions)
      newPromise =
        status === 'D'
          ? Promise.resolve(null)
          : readCatFileBlobDecoded(repoRoot, `${target.compareRef}:${safePath}`, execOptions)
      break
    }
  }

  const [decodedOld, decodedNew] = await Promise.all([oldPromise, newPromise])

  if (decodedOld?.isBinary || decodedNew?.isBinary) {
    return {
      oldContent: null,
      newContent: null,
      oldLabel,
      newLabel,
      isBinary: true,
      isTruncated: false
    }
  }

  return {
    oldContent: decodedOld?.content ?? null,
    newContent: decodedNew?.content ?? null,
    oldLabel,
    newLabel,
    isBinary: false,
    isTruncated: Boolean(decodedOld?.isTruncated || decodedNew?.isTruncated)
  }
}
