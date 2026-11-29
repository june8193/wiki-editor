import { toErrorMessage } from '@shared/errors'
import type { WikiWorkspaceApi } from '@shared/ipc'
import {
  filterTopLevelWorkspaceEntries,
  getParentPath,
  getWorkspacePathKey,
  isMarkdownFileName,
  isNestedOrSameWorkspacePath,
  isSameWorkspacePath,
  readDirectoriesSettled,
  remapPathPrefix,
  toWorkspaceRelativePath,
  type WorkspaceChangeEvent,
  type WorkspaceEntry,
  type WorkspaceEntryKind,
  type WorkspaceMovedEntry,
  type WorkspaceSummary
} from '@shared/workspace'
import type { OpenedWorkspaceTreeData } from './MainWindowWorkspaceLifecycle'

export interface WorkspaceTreeState {
  rootEntries: readonly WorkspaceEntry[]
  childrenByDir: Readonly<Record<string, readonly WorkspaceEntry[]>>
  expandedDirs: ReadonlySet<string>
  loadingDirs: ReadonlySet<string>
  selectedPaths: readonly string[]
}

export interface WorkspaceTreeSnapshot {
  workspace: WorkspaceSummary | null
  treeState: WorkspaceTreeState
  markdownFiles: readonly WorkspaceEntry[]
}

export interface WorkspaceTreeStoreOptions {
  workspaceApi: Pick<
    WikiWorkspaceApi,
    | 'readDir'
    | 'listMarkdownFiles'
    | 'onChanged'
    | 'createEntry'
    | 'renameEntry'
    | 'moveEntries'
    | 'deleteEntry'
  >
  onError: (message: string | null, error?: unknown) => void
  onWorkspaceChanged?: (event: WorkspaceChangeEvent) => void
  onEntryRenamed?: (oldPath: string, renamed: WorkspaceEntry) => void
  onEntryDeleted?: (deletedPath: string) => void
  onFileCreated?: (created: WorkspaceEntry) => void
}

function dedupeWorkspacePaths(paths: readonly string[]): string[] {
  const seen = new Set<string>()
  const unique: string[] = []
  for (const path of paths) {
    const key = getWorkspacePathKey(path)
    if (!key || seen.has(key)) continue
    seen.add(key)
    unique.push(path)
  }
  return unique
}

/**
 * Pure TypeScript store managing directory tree state, multi-selection, 1-depth lazy folder loading,
 * file/folder CRUD, and file-watch tree refreshes.
 */
export class WorkspaceTreeStore {
  private readonly workspaceApi: WorkspaceTreeStoreOptions['workspaceApi']
  private readonly onError: WorkspaceTreeStoreOptions['onError']
  private readonly onWorkspaceChanged?: WorkspaceTreeStoreOptions['onWorkspaceChanged']
  private readonly onEntryRenamed?: WorkspaceTreeStoreOptions['onEntryRenamed']
  private readonly onEntryDeleted?: WorkspaceTreeStoreOptions['onEntryDeleted']
  private readonly onFileCreated?: WorkspaceTreeStoreOptions['onFileCreated']

  private workspace: WorkspaceSummary | null = null
  private rootEntries: WorkspaceEntry[] = []
  private childrenByDir: Record<string, WorkspaceEntry[]> = {}
  private markdownFiles: WorkspaceEntry[] = []
  private expandedDirs = new Set<string>()
  private loadingDirs = new Set<string>()
  private selectedTreePaths: string[] = []
  private selectionAnchorPath: string | null = null
  private markdownFilesSeq = 0
  private started = false
  private unsubscribeWatch: (() => void) | null = null
  private readonly listeners = new Set<() => void>()
  private snapshot: WorkspaceTreeSnapshot

  constructor(options: WorkspaceTreeStoreOptions) {
    this.workspaceApi = options.workspaceApi
    this.onError = options.onError
    this.onWorkspaceChanged = options.onWorkspaceChanged
    this.onEntryRenamed = options.onEntryRenamed
    this.onEntryDeleted = options.onEntryDeleted
    this.onFileCreated = options.onFileCreated
    this.snapshot = this.buildSnapshot()
  }

  private buildSnapshot(): WorkspaceTreeSnapshot {
    return {
      workspace: this.workspace,
      treeState: {
        rootEntries: this.rootEntries,
        childrenByDir: this.childrenByDir,
        expandedDirs: this.expandedDirs,
        loadingDirs: this.loadingDirs,
        selectedPaths: this.selectedTreePaths
      },
      markdownFiles: this.markdownFiles
    }
  }

  private emit(): void {
    this.snapshot = this.buildSnapshot()
    for (const listener of this.listeners) {
      listener()
    }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot = (): WorkspaceTreeSnapshot => this.snapshot

  start = (): (() => void) => {
    if (this.started) {
      return () => {
        this.dispose()
      }
    }
    this.started = true
    this.unsubscribeWatch = this.workspaceApi.onChanged((event) => {
      if (!this.started) return
      void this.refreshTree()
      this.onWorkspaceChanged?.(event)
    })
    return () => {
      this.dispose()
    }
  }

  dispose = (): void => {
    this.started = false
    this.unsubscribeWatch?.()
    this.unsubscribeWatch = null
  }

  getExpandedDirs = (): ReadonlySet<string> => this.expandedDirs

  applyOpenedWorkspace = (opened: OpenedWorkspaceTreeData): void => {
    const nextExpandedDirs = new Set(opened.expandedDirs)
    const nextChildrenByDir: Record<string, WorkspaceEntry[]> = {}
    for (const [dir, entries] of Object.entries(opened.childrenByDir)) {
      nextChildrenByDir[dir] = [...entries]
    }
    this.markdownFilesSeq += 1
    this.workspace = opened.workspace
    this.rootEntries = [...opened.rootEntries]
    this.childrenByDir = nextChildrenByDir
    this.markdownFiles = [...opened.markdownFiles]
    this.expandedDirs = nextExpandedDirs
    this.selectedTreePaths = []
    this.selectionAnchorPath = null
    this.emit()
  }

  setSelectedTreePath = (path: string | null): void => {
    if (path === null) {
      this.selectedTreePaths = []
      this.selectionAnchorPath = null
    } else {
      this.selectedTreePaths = [path]
      this.selectionAnchorPath = path
    }
    this.emit()
  }

  toggleSelectTreePath = (path: string): void => {
    const exists = this.selectedTreePaths.some((item) => isSameWorkspacePath(item, path))
    this.selectedTreePaths = exists
      ? this.selectedTreePaths.filter((item) => !isSameWorkspacePath(item, path))
      : [...this.selectedTreePaths, path]
    this.selectionAnchorPath = path
    this.emit()
  }

  selectTreePathRange = (
    targetPath: string,
    visibleEntries: readonly WorkspaceEntry[]
  ): void => {
    const targetIndex = visibleEntries.findIndex((entry) =>
      isSameWorkspacePath(entry.path, targetPath)
    )
    if (targetIndex === -1) {
      this.setSelectedTreePath(targetPath)
      return
    }
    const anchorIndex = this.selectionAnchorPath
      ? visibleEntries.findIndex((entry) =>
          isSameWorkspacePath(entry.path, this.selectionAnchorPath!)
        )
      : -1
    if (anchorIndex === -1) {
      this.setSelectedTreePath(visibleEntries[targetIndex].path)
      return
    }
    const start = Math.min(anchorIndex, targetIndex)
    const end = Math.max(anchorIndex, targetIndex)
    this.selectedTreePaths = visibleEntries.slice(start, end + 1).map((entry) => entry.path)
    this.emit()
  }

  resolveCreateParentDir = (): string | null => {
    if (!this.workspace) return null
    const selectedTreePath = this.selectedTreePaths[this.selectedTreePaths.length - 1] ?? null
    if (!selectedTreePath) return this.workspace.rootPath

    let matched = this.rootEntries.find((item) => item.path === selectedTreePath)
    if (!matched) {
      for (const children of Object.values(this.childrenByDir)) {
        matched = children.find((item) => item.path === selectedTreePath)
        if (matched) break
      }
    }
    if (matched?.kind === 'directory') {
      return matched.path
    }
    return getParentPath(selectedTreePath, this.workspace.rootPath)
  }

  private refreshMarkdownFiles = async (expectedRootPath?: string): Promise<void> => {
    const targetRoot = expectedRootPath ?? this.workspace?.rootPath
    if (!targetRoot) {
      this.markdownFilesSeq += 1
      this.markdownFiles = []
      this.emit()
      return
    }

    const seq = ++this.markdownFilesSeq
    try {
      const files = await this.workspaceApi.listMarkdownFiles()
      if (seq !== this.markdownFilesSeq || this.workspace?.rootPath !== targetRoot) {
        return
      }
      this.markdownFiles = files
      this.emit()
    } catch {
      // Keep the last known list if background file enumeration fails transiently.
    }
  }

  refreshTree = async (): Promise<void> => {
    const currentWs = this.workspace
    if (!currentWs) return

    void this.refreshMarkdownFiles(currentWs.rootPath)
    try {
      const topEntries = await this.workspaceApi.readDir()
      if (this.workspace?.rootPath !== currentWs.rootPath) return
      this.rootEntries = topEntries

      const expandedList = [...this.expandedDirs]
      if (expandedList.length === 0) {
        this.childrenByDir = {}
        this.emit()
        return
      }

      const loadedDirs = await readDirectoriesSettled(this.workspaceApi.readDir, expandedList)
      if (this.workspace?.rootPath !== currentWs.rootPath) return

      const nextChildren: Record<string, WorkspaceEntry[]> = {}
      for (const loaded of loadedDirs) {
        nextChildren[loaded.dirPath] = loaded.entries
      }
      this.childrenByDir = nextChildren
      this.emit()
    } catch (error: unknown) {
      this.onError(toErrorMessage(error, '폴더 트리를 새로고침하지 못했습니다.'), error)
    }
  }

  private loadDirectoryChildren = async (dirPath: string): Promise<void> => {
    const currentWs = this.workspace
    if (!currentWs) return
    const nextLoading = new Set(this.loadingDirs)
    nextLoading.add(dirPath)
    this.loadingDirs = nextLoading
    this.emit()
    try {
      const entries = await this.workspaceApi.readDir(dirPath)
      if (this.workspace?.rootPath !== currentWs.rootPath) return
      this.childrenByDir = { ...this.childrenByDir, [dirPath]: entries }
    } catch (error: unknown) {
      this.onError(toErrorMessage(error, '하위 폴더를 불러오지 못했습니다.'), error)
    } finally {
      const settledLoading = new Set(this.loadingDirs)
      settledLoading.delete(dirPath)
      this.loadingDirs = settledLoading
      this.emit()
    }
  }

  ensureExpanded = async (dirPath: string): Promise<void> => {
    if (!this.expandedDirs.has(dirPath)) {
      const nextExpanded = new Set(this.expandedDirs)
      nextExpanded.add(dirPath)
      this.expandedDirs = nextExpanded
      this.emit()
    }
    if (!this.childrenByDir[dirPath]) {
      await this.loadDirectoryChildren(dirPath)
    }
  }

  toggleDirectory = (entry: WorkspaceEntry): void => {
    if (this.expandedDirs.has(entry.path)) {
      const nextExpanded = new Set(this.expandedDirs)
      nextExpanded.delete(entry.path)
      this.expandedDirs = nextExpanded
      this.emit()
      return
    }
    void this.ensureExpanded(entry.path)
  }

  private refreshDirectory = async (dirPath: string): Promise<void> => {
    const currentWs = this.workspace
    if (!currentWs) return
    const entries = await this.workspaceApi.readDir(dirPath)
    if (this.workspace?.rootPath !== currentWs.rootPath) return
    if (isSameWorkspacePath(dirPath, currentWs.rootPath)) {
      this.rootEntries = entries
    } else {
      this.childrenByDir = { ...this.childrenByDir, [dirPath]: entries }
    }
    this.emit()
  }

  createEntry = async (
    parentDirPath: string,
    name: string,
    kind: WorkspaceEntryKind
  ): Promise<void> => {
    const currentWs = this.workspace
    this.onError(null)
    try {
      const created = await this.workspaceApi.createEntry(parentDirPath, name, kind, '')
      await this.refreshDirectory(parentDirPath)
      if (currentWs && kind === 'file' && isMarkdownFileName(created.name)) {
        await this.refreshMarkdownFiles(currentWs.rootPath)
      }
      this.setSelectedTreePath(created.path)
      if (kind === 'file') {
        this.onFileCreated?.(created)
      }
    } catch (error: unknown) {
      this.onError(toErrorMessage(error, '새 항목을 생성하지 못했습니다.'), error)
    }
  }

  private applyTreePathRemappings(
    remappings: readonly WorkspaceMovedEntry[],
    rootPath: string
  ): void {
    const remapWithEntries = (
      candidatePath: string,
      entries: readonly WorkspaceMovedEntry[]
    ): string => {
      const matched = entries.find((item) =>
        item.entry.kind === 'directory'
          ? isNestedOrSameWorkspacePath(candidatePath, item.oldPath)
          : isSameWorkspacePath(candidatePath, item.oldPath)
      )
      return matched
        ? remapPathPrefix(candidatePath, matched.oldPath, matched.entry.path)
        : candidatePath
    }

    const dirRemappings = remappings.filter((item) => item.entry.kind === 'directory')
    if (dirRemappings.length > 0) {
      const nextExpanded = new Set<string>()
      for (const dir of this.expandedDirs) {
        nextExpanded.add(remapWithEntries(dir, dirRemappings))
      }
      this.expandedDirs = nextExpanded

      const nextChildren: Record<string, WorkspaceEntry[]> = {}
      for (const [dir, entries] of Object.entries(this.childrenByDir)) {
        const remappedDir = remapWithEntries(dir, dirRemappings)
        nextChildren[remappedDir] = entries.map((item) => {
          const remappedPath = remapWithEntries(item.path, dirRemappings)
          if (remappedPath === item.path) return item
          return {
            ...item,
            path: remappedPath,
            relativePath: toWorkspaceRelativePath(rootPath, remappedPath) || item.relativePath
          }
        })
      }
      this.childrenByDir = nextChildren
    }

    this.selectedTreePaths = dedupeWorkspacePaths(
      this.selectedTreePaths.map((path) => remapWithEntries(path, remappings))
    )
    this.selectionAnchorPath = this.selectionAnchorPath
      ? remapWithEntries(this.selectionAnchorPath, remappings)
      : this.selectionAnchorPath
    this.emit()
  }

  renameEntry = async (targetPath: string, newName: string): Promise<void> => {
    const currentWs = this.workspace
    if (!currentWs) return
    this.onError(null)
    try {
      const renamed = await this.workspaceApi.renameEntry(targetPath, newName)
      this.applyTreePathRemappings([{ oldPath: targetPath, entry: renamed }], currentWs.rootPath)
      const parentDir = getParentPath(targetPath, currentWs.rootPath)
      await this.refreshDirectory(parentDir)
      if (
        renamed.kind === 'directory' ||
        isMarkdownFileName(renamed.name) ||
        isMarkdownFileName(targetPath)
      ) {
        await this.refreshMarkdownFiles(currentWs.rootPath)
      }
      this.setSelectedTreePath(renamed.path)
      this.onEntryRenamed?.(targetPath, renamed)
    } catch (error: unknown) {
      this.onError(toErrorMessage(error, '이름을 변경하지 못했습니다.'), error)
    }
  }

  private refreshAffectedDirectories = async (
    candidateDirs: readonly string[],
    rootPath: string,
    isExcludedDir: (dirPath: string) => boolean,
    shouldRefreshMarkdown: boolean
  ): Promise<void> => {
    const dirsToRefresh = dedupeWorkspacePaths(
      candidateDirs.filter((dirPath) => !isExcludedDir(dirPath))
    )
    await Promise.all(dirsToRefresh.map((dirPath) => this.refreshDirectory(dirPath)))
    if (this.workspace?.rootPath !== rootPath) return
    if (shouldRefreshMarkdown) {
      await this.refreshMarkdownFiles(rootPath)
    }
  }

  moveEntries = async (sourcePaths: readonly string[], targetDirPath: string): Promise<void> => {
    const currentWs = this.workspace
    if (!currentWs || sourcePaths.length === 0) return
    this.onError(null)
    try {
      const movedEntries = await this.workspaceApi.moveEntries([...sourcePaths], targetDirPath)
      if (movedEntries.length === 0) return

      this.applyTreePathRemappings(movedEntries, currentWs.rootPath)
      for (const moved of movedEntries) {
        this.onEntryRenamed?.(moved.oldPath, moved.entry)
      }

      const candidateDirs = [
        ...movedEntries.map((moved) => getParentPath(moved.oldPath, currentWs.rootPath)),
        targetDirPath
      ]
      const isInsideMovedDir = (dirPath: string): boolean =>
        movedEntries.some(
          (moved) =>
            moved.entry.kind === 'directory' &&
            isNestedOrSameWorkspacePath(dirPath, moved.oldPath)
        )
      const shouldRefreshMarkdown = movedEntries.some(
        (moved) =>
          moved.entry.kind === 'directory' ||
          isMarkdownFileName(moved.entry.name) ||
          isMarkdownFileName(moved.oldPath)
      )
      await this.refreshAffectedDirectories(
        candidateDirs,
        currentWs.rootPath,
        isInsideMovedDir,
        shouldRefreshMarkdown
      )
    } catch (error: unknown) {
      this.onError(toErrorMessage(error, '항목을 이동하지 못했습니다.'), error)
    }
  }

  deleteEntries = async (entries: readonly WorkspaceEntry[]): Promise<void> => {
    const currentWs = this.workspace
    if (!currentWs || entries.length === 0) return
    const targets = filterTopLevelWorkspaceEntries(entries)
    if (targets.length === 0) return

    this.onError(null)
    const deletedTargets: WorkspaceEntry[] = []
    try {
      for (const target of targets) {
        await this.workspaceApi.deleteEntry(target.path)
        deletedTargets.push(target)
      }
    } catch (error: unknown) {
      this.onError(toErrorMessage(error, '항목을 삭제하지 못했습니다.'), error)
    }

    if (deletedTargets.length === 0) return

    const isUnderDeletedTarget = (candidatePath: string): boolean =>
      deletedTargets.some((target) => isNestedOrSameWorkspacePath(candidatePath, target.path))

    const nextExpanded = new Set<string>()
    for (const dir of this.expandedDirs) {
      if (!isUnderDeletedTarget(dir)) {
        nextExpanded.add(dir)
      }
    }
    this.expandedDirs = nextExpanded

    const nextChildren: Record<string, WorkspaceEntry[]> = {}
    for (const [dir, dirEntries] of Object.entries(this.childrenByDir)) {
      if (!isUnderDeletedTarget(dir)) {
        nextChildren[dir] = dirEntries
      }
    }
    this.childrenByDir = nextChildren
    this.selectedTreePaths = this.selectedTreePaths.filter((path) => !isUnderDeletedTarget(path))
    this.selectionAnchorPath =
      this.selectionAnchorPath && isUnderDeletedTarget(this.selectionAnchorPath)
        ? null
        : this.selectionAnchorPath
    this.emit()

    for (const target of deletedTargets) {
      this.onEntryDeleted?.(target.path)
    }

    const candidateDirs = deletedTargets.map((target) =>
      getParentPath(target.path, currentWs.rootPath)
    )
    const shouldRefreshMarkdown = deletedTargets.some(
      (target) => target.kind === 'directory' || isMarkdownFileName(target.name)
    )
    await this.refreshAffectedDirectories(
      candidateDirs,
      currentWs.rootPath,
      isUnderDeletedTarget,
      shouldRefreshMarkdown
    )
  }
}
