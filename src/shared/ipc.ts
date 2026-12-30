import { WIKI_IPC_CONTRACT } from './ipcContract'

export type { FocusOpenWorkspaceResult, OpenWorkspaceInNewWindowResult } from './workspace'
export type {
  AppMenuCommand,
  DiagramExportFormat,
  DiagramSaveRequest,
  DiagramSaveResult,
  MainMenuAction,
  WikiApi,
  WikiApiPartialStub,
  WikiBufferApi,
  WikiClipboardApi,
  WikiConfigApi,
  WikiDiagramApi,
  WikiFrontmatterApi,
  WikiGitApi,
  WikiLogApi,
  WikiMenuApi,
  WikiShellApi,
  WikiTerminalApi,
  WikiUpdateApi,
  WikiWindowApi,
  WikiWorkspaceApi,
  WikiWorkspaceStateApi
} from './ipcContract'

export const CONFIG_IPC_CHANNELS = {
  get: WIKI_IPC_CONTRACT.config.get.channel,
  update: WIKI_IPC_CONTRACT.config.update.channel,
  getPath: WIKI_IPC_CONTRACT.config.getConfigPath.channel,
  readRaw: WIKI_IPC_CONTRACT.config.readRaw.channel,
  saveRaw: WIKI_IPC_CONTRACT.config.saveRaw.channel,
  toggleFavoriteWorkspace: WIKI_IPC_CONTRACT.config.toggleFavoriteWorkspace.channel,
  removeFavoriteWorkspace: WIKI_IPC_CONTRACT.config.removeFavoriteWorkspace.channel,
  changed: WIKI_IPC_CONTRACT.config.onChanged.channel
} as const

export const WORKSPACE_IPC_CHANNELS = {
  selectFolder: WIKI_IPC_CONTRACT.workspace.selectFolder.channel,
  open: WIKI_IPC_CONTRACT.workspace.open.channel,
  openInNewWindow: WIKI_IPC_CONTRACT.workspace.openInNewWindow.channel,
  focusIfOpen: WIKI_IPC_CONTRACT.workspace.focusIfOpen.channel,
  readDir: WIKI_IPC_CONTRACT.workspace.readDir.channel,
  listMarkdownFiles: WIKI_IPC_CONTRACT.workspace.listMarkdownFiles.channel,
  search: WIKI_IPC_CONTRACT.workspace.search.channel,
  searchSymbols: WIKI_IPC_CONTRACT.workspace.searchSymbols.channel,
  readFile: WIKI_IPC_CONTRACT.workspace.readFile.channel,
  writeFile: WIKI_IPC_CONTRACT.workspace.writeFile.channel,
  createEntry: WIKI_IPC_CONTRACT.workspace.createEntry.channel,
  renameEntry: WIKI_IPC_CONTRACT.workspace.renameEntry.channel,
  moveEntries: WIKI_IPC_CONTRACT.workspace.moveEntries.channel,
  deleteEntry: WIKI_IPC_CONTRACT.workspace.deleteEntry.channel,
  ingestImage: WIKI_IPC_CONTRACT.workspace.ingestImage.channel,
  watch: WIKI_IPC_CONTRACT.workspace.watch.channel,
  unwatch: WIKI_IPC_CONTRACT.workspace.unwatch.channel,
  changed: WIKI_IPC_CONTRACT.workspace.onChanged.channel
} as const

export const WORKSPACE_STATE_IPC_CHANNELS = {
  get: WIKI_IPC_CONTRACT.workspaceState.get.channel,
  save: WIKI_IPC_CONTRACT.workspaceState.save.channel
} as const

export const FRONTMATTER_IPC_CHANNELS = {
  getSchema: WIKI_IPC_CONTRACT.frontmatter.getSchema.channel,
  createDefaultSchema: WIKI_IPC_CONTRACT.frontmatter.createDefaultSchema.channel,
  saveSchema: WIKI_IPC_CONTRACT.frontmatter.saveSchema.channel,
  getFieldValues: WIKI_IPC_CONTRACT.frontmatter.getFieldValues.channel,
  schemaChanged: WIKI_IPC_CONTRACT.frontmatter.onSchemaChanged.channel
} as const

export const GIT_IPC_CHANNELS = {
  status: WIKI_IPC_CONTRACT.git.status.channel,
  init: WIKI_IPC_CONTRACT.git.init.channel,
  stage: WIKI_IPC_CONTRACT.git.stage.channel,
  stageAll: WIKI_IPC_CONTRACT.git.stageAll.channel,
  unstage: WIKI_IPC_CONTRACT.git.unstage.channel,
  unstageAll: WIKI_IPC_CONTRACT.git.unstageAll.channel,
  discard: WIKI_IPC_CONTRACT.git.discard.channel,
  discardAll: WIKI_IPC_CONTRACT.git.discardAll.channel,
  commit: WIKI_IPC_CONTRACT.git.commit.channel,
  branches: WIKI_IPC_CONTRACT.git.branches.channel,
  checkout: WIKI_IPC_CONTRACT.git.checkout.channel,
  pull: WIKI_IPC_CONTRACT.git.pull.channel,
  push: WIKI_IPC_CONTRACT.git.push.channel,
  fetch: WIKI_IPC_CONTRACT.git.fetch.channel,
  autoFetch: WIKI_IPC_CONTRACT.git.autoFetch.channel,
  sync: WIKI_IPC_CONTRACT.git.sync.channel,
  log: WIKI_IPC_CONTRACT.git.log.channel,
  commitDetail: WIKI_IPC_CONTRACT.git.commitDetail.channel,
  diff: WIKI_IPC_CONTRACT.git.diff.channel,
  diffContents: WIKI_IPC_CONTRACT.git.diffContents.channel,
  readBlobSnapshot: WIKI_IPC_CONTRACT.git.readBlobSnapshot.channel,
  compareRefs: WIKI_IPC_CONTRACT.git.compareRefs.channel,
  compareSummary: WIKI_IPC_CONTRACT.git.compareSummary.channel,
  stashList: WIKI_IPC_CONTRACT.git.stashList.channel,
  stashDetail: WIKI_IPC_CONTRACT.git.stashDetail.channel,
  stashCreate: WIKI_IPC_CONTRACT.git.stashCreate.channel,
  stashApply: WIKI_IPC_CONTRACT.git.stashApply.channel,
  stashPop: WIKI_IPC_CONTRACT.git.stashPop.channel,
  stashDrop: WIKI_IPC_CONTRACT.git.stashDrop.channel,
  stashClear: WIKI_IPC_CONTRACT.git.stashClear.channel
} as const

export const MENU_IPC_CHANNELS = {
  command: WIKI_IPC_CONTRACT.menu.onCommand.channel,
  runAction: WIKI_IPC_CONTRACT.menu.runAction.channel
} as const

export const BUFFER_IPC_CHANNELS = {
  getSnapshot: WIKI_IPC_CONTRACT.buffer.getSnapshot.channel,
  openWorkspaceFile: WIKI_IPC_CONTRACT.buffer.openWorkspaceFile.channel,
  openConfigDocument: WIKI_IPC_CONTRACT.buffer.openConfigDocument.channel,
  refreshCleanConfig: WIKI_IPC_CONTRACT.buffer.refreshCleanConfig.channel,
  updateContent: WIKI_IPC_CONTRACT.buffer.updateContent.channel,
  setEncoding: WIKI_IPC_CONTRACT.buffer.setEncoding.channel,
  reopenWithEncoding: WIKI_IPC_CONTRACT.buffer.reopenWithEncoding.channel,
  saveBuffer: WIKI_IPC_CONTRACT.buffer.saveBuffer.channel,
  syncWindowTabs: WIKI_IPC_CONTRACT.buffer.syncWindowTabs.channel,
  setAutoSavePaused: WIKI_IPC_CONTRACT.buffer.setAutoSavePaused.channel,
  syncRenamedPath: WIKI_IPC_CONTRACT.buffer.syncRenamedPath.channel,
  syncDeletedPath: WIKI_IPC_CONTRACT.buffer.syncDeletedPath.channel,
  reconcileWorkspaceBuffersWithDisk:
    WIKI_IPC_CONTRACT.buffer.reconcileWorkspaceBuffersWithDisk.channel,
  prepareDiscardPaths: WIKI_IPC_CONTRACT.buffer.prepareDiscardPaths.channel,
  finishDiscardPaths: WIKI_IPC_CONTRACT.buffer.finishDiscardPaths.channel,
  clearWorkspaceBuffers: WIKI_IPC_CONTRACT.buffer.clearWorkspaceBuffers.channel,
  event: WIKI_IPC_CONTRACT.buffer.onEvent.channel
} as const

export const LOG_IPC_CHANNELS = {
  write: WIKI_IPC_CONTRACT.log.write.channel
} as const

export const CLIPBOARD_IPC_CHANNELS = {
  writeText: WIKI_IPC_CONTRACT.clipboard.writeText.channel
} as const

export const SHELL_IPC_CHANNELS = {
  openExternalUrl: WIKI_IPC_CONTRACT.shell.openExternalUrl.channel
} as const

export const DIAGRAM_IPC_CHANNELS = {
  copyText: WIKI_IPC_CONTRACT.diagram.copyText.channel,
  copyImage: WIKI_IPC_CONTRACT.diagram.copyImage.channel,
  saveFile: WIKI_IPC_CONTRACT.diagram.saveFile.channel
} as const

export const WINDOW_IPC_CHANNELS = {
  getInitContext: WIKI_IPC_CONTRACT.window.getInitContext.channel,
  detachTabToNewWindow: WIKI_IPC_CONTRACT.window.detachTabToNewWindow.channel,
  startTabDrag: WIKI_IPC_CONTRACT.window.startTabDrag.channel,
  updateTabDragOutcome: WIKI_IPC_CONTRACT.window.updateTabDragOutcome.channel,
  acceptTabDragDrop: WIKI_IPC_CONTRACT.window.acceptTabDragDrop.channel,
  endTabDrag: WIKI_IPC_CONTRACT.window.endTabDrag.channel,
  dragStateChanged: WIKI_IPC_CONTRACT.window.onTabDragStateChanged.channel,
  closeCurrent: WIKI_IPC_CONTRACT.window.closeCurrent.channel,
  closeRequested: WIKI_IPC_CONTRACT.window.onCloseRequested.channel,
  resolveCloseRequest: WIKI_IPC_CONTRACT.window.resolveCloseRequest.channel,
  setCloseFlushEnabled: WIKI_IPC_CONTRACT.window.setCloseFlushEnabled.channel
} as const

export const TERMINAL_IPC_CHANNELS = {
  listProfiles: WIKI_IPC_CONTRACT.terminal.listProfiles.channel,
  createSession: WIKI_IPC_CONTRACT.terminal.createSession.channel,
  write: WIKI_IPC_CONTRACT.terminal.write.channel,
  resize: WIKI_IPC_CONTRACT.terminal.resize.channel,
  closeSession: WIKI_IPC_CONTRACT.terminal.closeSession.channel,
  openExternalUrl: WIKI_IPC_CONTRACT.terminal.openExternalUrl.channel,
  data: WIKI_IPC_CONTRACT.terminal.onData.channel,
  exit: WIKI_IPC_CONTRACT.terminal.onExit.channel
} as const

export const UPDATE_IPC_CHANNELS = {
  checkForUpdates: WIKI_IPC_CONTRACT.update.checkForUpdates.channel,
  getStatus: WIKI_IPC_CONTRACT.update.getStatus.channel,
  quitAndInstall: WIKI_IPC_CONTRACT.update.quitAndInstall.channel,
  statusChanged: WIKI_IPC_CONTRACT.update.onStatusChanged.channel
} as const
