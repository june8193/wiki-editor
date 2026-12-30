import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import iconv from 'iconv-lite'
import { describe, expect, it } from 'vitest'
import { GIT_DIFF_MAX_BYTES } from '@shared/git'
import { withGitTestSandbox } from './gitTestSandbox'

describe('GitService.diffContents integration', () => {
  it('loads old/new contents for staged, unstaged, untracked, deleted, renamed, binary, EUC-KR, and >1MB truncated files', () =>
    withGitTestSandbox(async (sandbox) => {
      const { service, tempRoot, repoDir, nonGitDir, runGit } = sandbox

      await expect(
        service.diffContents(nonGitDir, { kind: 'unstaged', path: 'note.md', status: 'M' })
      ).rejects.toThrow(/Git 저장소가 아닙니다/)

      await service.init(repoDir)

      // Path security
      const outsideFile = join(tempRoot, 'outside.md')
      await writeFile(outsideFile, 'outside secret', 'utf8')
      await expect(
        service.diffContents(repoDir, { kind: 'unstaged', path: '../outside.md', status: 'M' })
      ).rejects.toThrow(/저장소 밖/)
      await expect(
        service.diffContents(repoDir, {
          kind: 'staged',
          path: 'note.md',
          origPath: '../outside.md',
          status: 'R'
        })
      ).rejects.toThrow(/저장소 밖/)

      // 1. Unborn repo: untracked '?' & staged 'A'
      await writeFile(join(repoDir, 'untracked.md'), '# 미추적\n본문', 'utf8')
      const untracked = await service.diffContents(repoDir, {
        kind: 'unstaged',
        path: 'untracked.md',
        status: '?'
      })
      expect(untracked).toMatchObject({
        oldContent: null,
        newContent: '# 미추적\n본문',
        isBinary: false,
        isTruncated: false
      })
      expect(untracked.oldLabel).toBeTruthy()
      expect(untracked.newLabel).toBeTruthy()

      await writeFile(join(repoDir, 'doc.md'), '# 첫 제목\n초기 내용\n', 'utf8')
      await runGit(repoDir, ['add', 'doc.md'])
      const stagedNew = await service.diffContents(repoDir, {
        kind: 'staged',
        path: 'doc.md',
        status: 'A'
      })
      expect(stagedNew).toMatchObject({
        oldContent: null,
        newContent: '# 첫 제목\n초기 내용\n',
        oldLabel: 'HEAD',
        isBinary: false,
        isTruncated: false
      })

      // Commit root commit & verify root commit diffContents
      await runGit(repoDir, ['commit', '-m', 'root commit'])
      const rootHash = (await runGit(repoDir, ['rev-parse', 'HEAD'])).trim()
      const rootCommit = await service.diffContents(repoDir, {
        kind: 'commit',
        commitHash: rootHash,
        shortHash: rootHash.slice(0, 7),
        path: 'doc.md',
        status: 'A'
      })
      expect(rootCommit).toMatchObject({
        oldContent: null,
        newContent: '# 첫 제목\n초기 내용\n',
        newLabel: rootHash.slice(0, 7),
        isBinary: false,
        isTruncated: false
      })

      // 2. Staged vs Unstaged modification
      await writeFile(join(repoDir, 'doc.md'), '# 첫 제목\n스테이징 수정\n', 'utf8')
      await runGit(repoDir, ['add', 'doc.md'])
      await writeFile(join(repoDir, 'doc.md'), '# 첫 제목\n워킹트리 수정\n', 'utf8')

      const stagedMod = await service.diffContents(repoDir, {
        kind: 'staged',
        path: 'doc.md',
        status: 'M'
      })
      expect(stagedMod).toMatchObject({
        oldContent: '# 첫 제목\n초기 내용\n',
        newContent: '# 첫 제목\n스테이징 수정\n',
        isBinary: false,
        isTruncated: false
      })

      const unstagedMod = await service.diffContents(repoDir, {
        kind: 'unstaged',
        path: 'doc.md',
        status: 'M'
      })
      expect(unstagedMod).toMatchObject({
        oldContent: '# 첫 제목\n스테이징 수정\n',
        newContent: '# 첫 제목\n워킹트리 수정\n',
        isBinary: false,
        isTruncated: false
      })

      // Commit & test rename ('R') and deletion ('D')
      await runGit(repoDir, ['add', 'doc.md'])
      await runGit(repoDir, ['commit', '-m', 'update doc'])
      await runGit(repoDir, ['mv', 'doc.md', 'renamed.md'])
      await writeFile(join(repoDir, 'renamed.md'), '# 이름 변경됨\n워킹트리 수정\n', 'utf8')
      await runGit(repoDir, ['add', 'renamed.md'])
      await runGit(repoDir, ['commit', '-m', 'rename doc'])
      const renameHash = (await runGit(repoDir, ['rev-parse', 'HEAD'])).trim()

      const renameCommit = await service.diffContents(repoDir, {
        kind: 'commit',
        commitHash: renameHash,
        shortHash: renameHash.slice(0, 7),
        path: 'renamed.md',
        origPath: 'doc.md',
        status: 'R'
      })
      expect(renameCommit).toMatchObject({
        oldContent: '# 첫 제목\n워킹트리 수정\n',
        newContent: '# 이름 변경됨\n워킹트리 수정\n',
        oldLabel: `${renameHash.slice(0, 7)}^`,
        newLabel: renameHash.slice(0, 7),
        isBinary: false,
        isTruncated: false
      })

      await runGit(repoDir, ['rm', 'renamed.md'])
      const stagedDel = await service.diffContents(repoDir, {
        kind: 'staged',
        path: 'renamed.md',
        status: 'D'
      })
      expect(stagedDel).toMatchObject({
        oldContent: '# 이름 변경됨\n워킹트리 수정\n',
        newContent: null,
        isBinary: false,
        isTruncated: false
      })
      await runGit(repoDir, ['reset', 'HEAD', '--', 'renamed.md'])
      await runGit(repoDir, ['checkout', '--', 'renamed.md'])

      // 3. EUC-KR encoding auto-detection
      await writeFile(join(repoDir, 'euckr.md'), iconv.encode('# 한글 제목\n옛 내용\n', 'cp949'))
      await runGit(repoDir, ['add', 'euckr.md'])
      await runGit(repoDir, ['commit', '-m', 'add euckr'])
      await writeFile(join(repoDir, 'euckr.md'), '# 한글 제목\nUTF8 새 내용\n', 'utf8')

      const euckrTransition = await service.diffContents(repoDir, {
        kind: 'unstaged',
        path: 'euckr.md',
        status: 'M'
      })
      expect(euckrTransition).toMatchObject({
        oldContent: '# 한글 제목\n옛 내용\n',
        newContent: '# 한글 제목\nUTF8 새 내용\n',
        isBinary: false,
        isTruncated: false
      })

      // 4. Binary detection
      await writeFile(join(repoDir, 'bin.dat'), Buffer.from([0x89, 0x50, 0x4e, 0x00, 0x0d, 0x0a]))
      const binResult = await service.diffContents(repoDir, {
        kind: 'unstaged',
        path: 'bin.dat',
        status: '?'
      })
      expect(binResult.isBinary).toBe(true)
      expect(binResult.oldContent).toBeNull()
      expect(binResult.newContent).toBeNull()

      // 5. >1MB truncation guard (working tree + committed cat-file multibyte boundary)
      const bigBody = 'A'.repeat(GIT_DIFF_MAX_BYTES + 128)
      await writeFile(join(repoDir, 'big.md'), bigBody, 'utf8')
      const bigResult = await service.diffContents(repoDir, {
        kind: 'unstaged',
        path: 'big.md',
        status: '?'
      })
      expect(bigResult.isBinary).toBe(false)
      expect(bigResult.isTruncated).toBe(true)
      expect(bigResult.newContent?.length).toBeLessThanOrEqual(GIT_DIFF_MAX_BYTES)

      // 6. Committed cat-file blob: multibyte UTF-8 boundary truncation + null-byte binary guard
      const bigUtf8 = 'x'.repeat(GIT_DIFF_MAX_BYTES - 1) + '가'.repeat(20)
      await writeFile(join(repoDir, 'big-utf8.md'), bigUtf8, 'utf8')
      await writeFile(join(repoDir, 'committed-bin.dat'), Buffer.from([0x41, 0x00, 0x42]))
      await runGit(repoDir, ['add', 'big-utf8.md', 'committed-bin.dat'])
      await runGit(repoDir, ['commit', '-m', 'add big utf8 and committed binary'])
      const bigCommitHash = (await runGit(repoDir, ['rev-parse', 'HEAD'])).trim()

      const bigUtf8Commit = await service.diffContents(repoDir, {
        kind: 'commit',
        commitHash: bigCommitHash,
        shortHash: bigCommitHash.slice(0, 7),
        path: 'big-utf8.md',
        status: 'A'
      })
      expect(bigUtf8Commit.isBinary).toBe(false)
      expect(bigUtf8Commit.isTruncated).toBe(true)
      expect(Buffer.byteLength(bigUtf8Commit.newContent ?? '', 'utf8')).toBeLessThanOrEqual(
        GIT_DIFF_MAX_BYTES
      )
      expect(bigUtf8Commit.newContent?.includes('\uFFFD')).toBe(false)

      const committedBin = await service.diffContents(repoDir, {
        kind: 'commit',
        commitHash: bigCommitHash,
        shortHash: bigCommitHash.slice(0, 7),
        path: 'committed-bin.dat',
        status: 'A'
      })
      expect(committedBin).toMatchObject({
        oldContent: null,
        newContent: null,
        isBinary: true,
        isTruncated: false
      })
    }), 20000)

  it('loads old/new contents for stash (tracked & untracked ^3) and branch-compare (three-dot & two-dot)', () =>
    withGitTestSandbox(async (sandbox) => {
      const { service, repoDir, runGit } = sandbox
      await service.init(repoDir)

      await writeFile(join(repoDir, 'base.md'), '# Base\nv1\n', 'utf8')
      await runGit(repoDir, ['add', 'base.md'])
      await runGit(repoDir, ['commit', '-m', 'base commit'])
      const defaultBranch = (await runGit(repoDir, ['rev-parse', '--abbrev-ref', 'HEAD'])).trim()

      // Create feature branch with change
      await runGit(repoDir, ['checkout', '-b', 'feature'])
      await writeFile(join(repoDir, 'base.md'), '# Base\nv2 feature\n', 'utf8')
      await runGit(repoDir, ['add', 'base.md'])
      await runGit(repoDir, ['commit', '-m', 'feature change'])

      // Advance base branch so three-dot merge-base differs from two-dot base tip
      await runGit(repoDir, ['checkout', defaultBranch])
      await writeFile(join(repoDir, 'base.md'), '# Base\nv2 main\n', 'utf8')
      await runGit(repoDir, ['add', 'base.md'])
      await runGit(repoDir, ['commit', '-m', 'main change'])

      const threeDot = await service.diffContents(repoDir, {
        kind: 'branch-compare',
        baseRef: defaultBranch,
        compareRef: 'feature',
        mode: 'three-dot',
        path: 'base.md',
        status: 'M'
      })
      expect(threeDot).toMatchObject({
        oldContent: '# Base\nv1\n',
        newContent: '# Base\nv2 feature\n',
        newLabel: 'feature',
        isBinary: false,
        isTruncated: false
      })

      const twoDot = await service.diffContents(repoDir, {
        kind: 'branch-compare',
        baseRef: defaultBranch,
        compareRef: 'feature',
        mode: 'two-dot',
        path: 'base.md',
        status: 'M'
      })
      expect(twoDot).toMatchObject({
        oldContent: '# Base\nv2 main\n',
        newContent: '# Base\nv2 feature\n',
        oldLabel: defaultBranch,
        newLabel: 'feature',
        isBinary: false,
        isTruncated: false
      })

      // Stash tracked + untracked (? -> ^3)
      await writeFile(join(repoDir, 'base.md'), '# Base\nv3 stashed\n', 'utf8')
      await writeFile(join(repoDir, 'stash-new.md'), '# Stash New\nbody\n', 'utf8')
      await service.stashCreate(repoDir, {
        scope: 'all',
        message: 'wip',
        includeUntracked: true
      })
      const stashes = await service.stashList(repoDir)
      expect(stashes.length).toBe(1)
      const stash = stashes[0]

      const stashTracked = await service.diffContents(repoDir, {
        kind: 'stash',
        stashRef: stash.ref,
        stashHash: stash.hash,
        path: 'base.md',
        status: 'M'
      })
      expect(stashTracked).toMatchObject({
        oldContent: '# Base\nv2 main\n',
        newContent: '# Base\nv3 stashed\n',
        oldLabel: `${stash.ref}^1`,
        newLabel: stash.ref,
        isBinary: false,
        isTruncated: false
      })

      const stashUntracked = await service.diffContents(repoDir, {
        kind: 'stash',
        stashRef: stash.ref,
        stashHash: stash.hash,
        path: 'stash-new.md',
        status: '?'
      })
      expect(stashUntracked).toMatchObject({
        oldContent: null,
        newContent: '# Stash New\nbody\n',
        newLabel: stash.ref,
        isBinary: false,
        isTruncated: false
      })
    }), 20000)
})
