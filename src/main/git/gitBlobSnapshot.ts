import {
  GIT_BLOB_SNAPSHOT_MAX_BYTES,
  type GitBlobSnapshot,
  type GitBlobSnapshotRequest
} from '@shared/symbol'
import { assertValidGitCompareRef } from './gitCompare'
import {
  inspectTargetFileState,
  readCatFileBlobDecoded,
  type DecodedGitBlobResult,
  type GitDiffExecOptions
} from './gitDiff'
import { assertValidGitHash } from './gitObjectParsing'

export function assertValidSnapshotRef(ref: unknown, label: string): string {
  const valid = assertValidGitCompareRef(ref, label)
  if (valid.includes(':')) {
    throw new Error(`유효한 ${label} 형식이 아닙니다.`)
  }
  return valid
}

export type ValidatedGitBlobSnapshotScope =
  | { kind: 'git-index'; displayRef: string }
  | { kind: 'git-ref'; ref: string; displayRef: string; untrackedParentRef?: string }

export function validateBlobSnapshotRequest(request: GitBlobSnapshotRequest): {
  scope: ValidatedGitBlobSnapshotScope
} {
  if (
    !request ||
    typeof request !== 'object' ||
    !request.scope ||
    typeof request.scope !== 'object' ||
    typeof request.scope.displayRef !== 'string'
  ) {
    throw new Error('유효하지 않은 스냅샷 요청 형식입니다.')
  }
  if (request.stashHash !== undefined) {
    assertValidGitHash(request.stashHash, 'Stash')
  }

  if (request.scope.kind === 'git-index') {
    return {
      scope: {
        kind: 'git-index',
        displayRef: request.scope.displayRef
      }
    }
  }

  if (request.scope.kind === 'git-ref') {
    const ref = assertValidSnapshotRef(request.scope.ref, '스냅샷 Ref')
    const untrackedParentRef =
      request.scope.untrackedParentRef !== undefined
        ? assertValidSnapshotRef(request.scope.untrackedParentRef, '미추적 부모 Ref')
        : undefined
    return {
      scope: {
        kind: 'git-ref',
        ref,
        displayRef: request.scope.displayRef,
        ...(untrackedParentRef !== undefined ? { untrackedParentRef } : {})
      }
    }
  }

  throw new Error('유효하지 않은 스냅샷 요청 형식입니다.')
}

export interface ReadGitBlobSnapshotOptions {
  repoRoot: string
  workspaceRealRoot: string
  safePath: string
  scope: ValidatedGitBlobSnapshotScope
  execOptions: GitDiffExecOptions
}

export async function readGitBlobSnapshot({
  repoRoot,
  workspaceRealRoot,
  safePath,
  scope,
  execOptions
}: ReadGitBlobSnapshotOptions): Promise<GitBlobSnapshot> {
  const [{ existsInWorkspace }, decoded] = await Promise.all([
    inspectTargetFileState(repoRoot, workspaceRealRoot, safePath),
    (async (): Promise<DecodedGitBlobResult> => {
      if (scope.kind === 'git-index') {
        return readCatFileBlobDecoded(
          repoRoot,
          `:${safePath}`,
          execOptions,
          GIT_BLOB_SNAPSHOT_MAX_BYTES
        )
      }
      try {
        return await readCatFileBlobDecoded(
          repoRoot,
          `${scope.ref}:${safePath}`,
          execOptions,
          GIT_BLOB_SNAPSHOT_MAX_BYTES
        )
      } catch (primaryError) {
        if (scope.untrackedParentRef) {
          return readCatFileBlobDecoded(
            repoRoot,
            `${scope.untrackedParentRef}:${safePath}`,
            execOptions,
            GIT_BLOB_SNAPSHOT_MAX_BYTES
          )
        }
        throw primaryError
      }
    })()
  ])

  return {
    path: safePath,
    scope,
    isBinary: decoded.isBinary,
    isTruncated: decoded.isTruncated,
    existsInWorkspace,
    encoding: decoded.encoding,
    content: decoded.content
  }
}
