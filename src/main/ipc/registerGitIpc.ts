import { WIKI_IPC_CONTRACT } from '@shared/ipcContract'
import type { GitService } from '../git/GitService'
import type { LogService } from '../logging/LogService'
import type { WorkspaceFsService } from '../workspace/WorkspaceFsService'
import { createIpcDispatcher, createWorkspaceRootContextResolver } from './ipcDispatcher'
import type { IpcMainLike, WebContentsLike } from './ipcHelpers'

export interface RegisterGitIpcOptions {
  ipcMain: IpcMainLike
  gitService: GitService
  workspaceService?: WorkspaceFsService
  resolveWorkspaceService?: (sender: WebContentsLike | undefined) => WorkspaceFsService | undefined
  logService?: LogService
}

/**
 * Registers git:* IPC handlers scoped strictly to the sender session's currently opened workspace.
 */
export function registerGitIpc({
  ipcMain,
  gitService,
  workspaceService,
  resolveWorkspaceService,
  logService
}: RegisterGitIpcOptions): () => void {
  const resolveService = resolveWorkspaceService ?? (() => workspaceService)

  const dispatch = createIpcDispatcher(ipcMain, {
    resolveContext: createWorkspaceRootContextResolver(resolveService),
    logService
  })

  return dispatch(WIKI_IPC_CONTRACT.git, {
    status: ({ rootPath }) => gitService.status(rootPath),
    init: ({ rootPath }) => gitService.init(rootPath),
    stage: ({ rootPath }, _wp, paths) => gitService.stage(rootPath, paths),
    stageAll: ({ rootPath }) => gitService.stageAll(rootPath),
    unstage: ({ rootPath }, _wp, paths) => gitService.unstage(rootPath, paths),
    unstageAll: ({ rootPath }) => gitService.unstageAll(rootPath),
    discard: ({ rootPath }, _wp, paths) => gitService.discard(rootPath, paths),
    discardAll: ({ rootPath }) => gitService.discardAll(rootPath),
    commit: ({ rootPath }, _wp, message) => gitService.commit(rootPath, message),
    branches: ({ rootPath }) => gitService.branches(rootPath),
    checkout: ({ rootPath }, _wp, branchName) => gitService.checkout(rootPath, branchName),
    pull: ({ rootPath }) => gitService.pull(rootPath),
    push: ({ rootPath }) => gitService.push(rootPath),
    fetch: ({ rootPath }) => gitService.fetch(rootPath),
    autoFetch: ({ rootPath }) => gitService.autoFetch(rootPath),
    sync: ({ rootPath }) => gitService.sync(rootPath),
    log: ({ rootPath }, _wp, options) => gitService.log(rootPath, options),
    commitDetail: ({ rootPath }, _wp, commitHash) => gitService.commitDetail(rootPath, commitHash),
    diff: ({ rootPath }, _wp, request) => gitService.diff(rootPath, request),
    diffContents: ({ rootPath }, _wp, request) => gitService.diffContents(rootPath, request),
    readBlobSnapshot: ({ rootPath }, _wp, request) =>
      gitService.readBlobSnapshot(rootPath, request),
    compareRefs: ({ rootPath }) => gitService.compareRefs(rootPath),
    compareSummary: ({ rootPath }, _wp, request) => gitService.compareSummary(rootPath, request),
    stashList: ({ rootPath }) => gitService.stashList(rootPath),
    stashDetail: ({ rootPath }, _wp, stashRef) => gitService.stashDetail(rootPath, stashRef),
    stashCreate: ({ rootPath }, _wp, options) => gitService.stashCreate(rootPath, options),
    stashApply: ({ rootPath }, _wp, stashRef) => gitService.stashApply(rootPath, stashRef),
    stashPop: ({ rootPath }, _wp, stashRef) => gitService.stashPop(rootPath, stashRef),
    stashDrop: ({ rootPath }, _wp, stashRef) => gitService.stashDrop(rootPath, stashRef),
    stashClear: ({ rootPath }) => gitService.stashClear(rootPath)
  })
}
