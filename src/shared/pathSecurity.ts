import { isNestedOrSameWorkspacePath, normalizeWorkspacePath } from './workspace'

export const WORKSPACE_OUTSIDE_ERROR_MESSAGE = '워크스페이스 루트 밖의 경로에는 접근할 수 없습니다.'
export const WORKSPACE_SYMLINK_ERROR_MESSAGE =
  '유효하지 않거나 워크스페이스 루트 밖을 가리키는 심볼릭 링크에는 접근할 수 없습니다.'

const WINDOWS_DRIVE_ROOT_RE = /^[a-zA-Z]:[\\/]/

/**
 * Resolves `.` and `..` segments lexically without Node `path` dependencies.
 */
export function resolveLexicalPath(inputPath: string): string {
  const normalized = normalizeWorkspacePath(inputPath)
  if (!normalized) return ''

  const isWindows = WINDOWS_DRIVE_ROOT_RE.test(normalized) || normalized.startsWith('\\\\')
  const sep = isWindows ? '\\' : '/'

  let prefix = ''
  let rest = normalized
  if (WINDOWS_DRIVE_ROOT_RE.test(normalized)) {
    prefix = `${normalized.slice(0, 2)}${sep}`
    rest = normalized.slice(3)
  } else if (normalized.startsWith('\\\\')) {
    const parts = normalized.slice(2).split('\\')
    const server = parts.shift() ?? ''
    const share = parts.shift() ?? ''
    prefix = `\\\\${server}${share ? `\\${share}` : ''}`
    rest = parts.join('\\')
  } else if (normalized.startsWith('/')) {
    prefix = '/'
    rest = normalized.slice(1)
  }

  const stack: string[] = []
  for (const segment of rest.split(/[\\/]/)) {
    if (!segment || segment === '.') {
      continue
    }
    if (segment === '..') {
      if (stack.length > 0 && stack[stack.length - 1] !== '..') {
        stack.pop()
      } else if (!prefix) {
        stack.push('..')
      }
      continue
    }
    stack.push(segment)
  }

  if (prefix) {
    if (prefix.startsWith('\\\\') && stack.length > 0) {
      return `${prefix}\\${stack.join(sep)}`
    }
    return `${prefix}${stack.join(sep)}`
  }
  return stack.join(sep) || '.'
}

/**
 * Returns true if targetPath is equal to or nested inside rootPath lexically.
 */
export function isPathInsideRoot(rootPath: string, targetPath: string): boolean {
  const resolvedRoot = resolveLexicalPath(rootPath)
  const resolvedTarget = resolveLexicalPath(targetPath)
  if (!resolvedRoot || !resolvedTarget) {
    return false
  }
  return isNestedOrSameWorkspacePath(resolvedTarget, resolvedRoot)
}

/**
 * Returns true if any segment of relativePath matches an entry in blockedNames.
 */
export function hasBlockedPathSegment(
  relativePath: string,
  blockedNames: ReadonlySet<string>
): boolean {
  if (!relativePath) return false
  return relativePath
    .split(/[\\/]/)
    .filter(Boolean)
    .some((segment) => blockedNames.has(segment))
}
