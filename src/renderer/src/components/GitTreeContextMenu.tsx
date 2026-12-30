import {
  useCallback,
  useEffect,
  useState,
  type MouseEvent as ReactMouseEvent
} from 'react'
import { AnchoredPopover } from './AnchoredPopover'
import { formatGitRepoCopyPath, type GitCopyPathMode } from '../utils/gitFilePresentation'

export interface GitTreeContextMenuTarget {
  kind: 'file' | 'dir'
  repoRelativePath: string
  x: number
  y: number
  onOpenPinnedDiff?: () => void
}

export interface GitTreeContextMenuProps {
  target: GitTreeContextMenuTarget | null
  onClose: () => void
  onCopyPath: (repoRelativePath: string, mode: GitCopyPathMode) => void
}

export interface UseGitTreeContextMenuOptions {
  workspaceRootPath?: string | null
  repoRoot?: string | null
  onCopyPath?: (repoRelativePath: string, mode: GitCopyPathMode) => void
}

/**
 * Manages open/close, workspace-reset, copy fallback, and file/dir trigger handlers
 * for a Git/Compare tree context menu.
 */
export function useGitTreeContextMenu({
  workspaceRootPath = null,
  repoRoot = null,
  onCopyPath
}: UseGitTreeContextMenuOptions = {}) {
  const [target, setTarget] = useState<GitTreeContextMenuTarget | null>(null)

  const closeMenu = useCallback(() => setTarget(null), [])

  useEffect(() => {
    closeMenu()
  }, [closeMenu, workspaceRootPath])

  const handleCopyPath = useCallback(
    (repoRelativePath: string, mode: GitCopyPathMode): void => {
      if (onCopyPath) {
        onCopyPath(repoRelativePath, mode)
        return
      }
      const formatted = formatGitRepoCopyPath(
        repoRelativePath,
        mode,
        repoRoot,
        workspaceRootPath
      )
      void navigator.clipboard?.writeText(formatted)
    },
    [onCopyPath, repoRoot, workspaceRootPath]
  )

  const openFileMenu = useCallback(
    (event: ReactMouseEvent, repoRelativePath: string, onOpenPinnedDiff: () => void): void => {
      event.preventDefault()
      event.stopPropagation()
      setTarget({
        kind: 'file',
        repoRelativePath,
        x: event.clientX,
        y: event.clientY,
        onOpenPinnedDiff
      })
    },
    []
  )

  const openDirMenu = useCallback((event: ReactMouseEvent, repoRelativePath: string): void => {
    event.preventDefault()
    event.stopPropagation()
    setTarget({
      kind: 'dir',
      repoRelativePath,
      x: event.clientX,
      y: event.clientY
    })
  }, [])

  return {
    target,
    openFileMenu,
    openDirMenu,
    closeMenu,
    handleCopyPath
  }
}

/**
 * Shared right-click context menu for Compare folder tree and Git Changes file/folder rows.
 */
export function GitTreeContextMenu({
  target,
  onClose,
  onCopyPath
}: GitTreeContextMenuProps) {
  if (!target) {
    return null
  }

  return (
    <AnchoredPopover
      point={{ x: target.x, y: target.y }}
      role="menu"
      className="tree-context-menu"
      onDismiss={onClose}
    >
      {target.kind === 'file' && target.onOpenPinnedDiff && (
        <>
          <button
            type="button"
            role="menuitem"
            className="context-menu-item"
            onClick={() => {
              const openPinnedDiff = target.onOpenPinnedDiff
              onClose()
              openPinnedDiff?.()
            }}
          >
            새 탭에서 Diff 열기
          </button>
          <div role="separator" className="context-menu-separator" />
        </>
      )}
      <button
        type="button"
        role="menuitem"
        className="context-menu-item"
        onClick={() => {
          const path = target.repoRelativePath
          onClose()
          onCopyPath(path, 'relative')
        }}
      >
        상대 경로 복사
      </button>
      <button
        type="button"
        role="menuitem"
        className="context-menu-item"
        onClick={() => {
          const path = target.repoRelativePath
          onClose()
          onCopyPath(path, 'absolute')
        }}
      >
        절대 경로 복사
      </button>
    </AnchoredPopover>
  )
}
