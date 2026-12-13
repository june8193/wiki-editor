# 01 — Diff 본문 온디맨드 로딩 및 마크다운 좌우 렌더링 비교 기본 뷰

**Spec:** [spec.md](../spec.md)

**What to build:** 5종 Diff 소스(`staged`, `unstaged`, `commit`, `stash`, `branch-compare`)에서 변경 전/후 전체 문서 본문을 온디맨드로 불러오는 IPC·런타임 캐시 경로를 구축하고, 마크다운 **Diff 탭** 헤더에 `[원문 좌우 | 원문 인라인 | 렌더링 비교]` 토글(세션 마지막 선택 모드 기억 포함, 비마크다운은 `[좌우 비교 | 인라인]` 유지)과 좌우 렌더링 비교 기본 화면(신규/삭제/로딩/오류/바이너리/절단 안내, 중앙 **분할 구분선**, **Mermaid 다이어그램 블록**, `wiki-asset:` 로컬 이미지, 라이트/다크 테마 연동)을 E2E로 동작하게 만든다.

**Blocked by:** None — can start immediately

**Status:** ready-for-agent

- [ ] `GitDiffViewMode`에 `'rendered'`가 추가되고 `GitDiffDocumentContents` 타입 및 전용 `git:diffContents` IPC 계약이 연결된다.
- [ ] `GitService.diffContents`가 5종 Diff 소스와 신규(`A`/`?`), 삭제(`D`), 이름변경(`R`), UTF-8/EUC-KR 자동 디코딩, 바이너리 감지, 1MB 절단 가드 및 좌/우 라벨(`oldLabel`/`newLabel`)을 정확히 반환한다.
- [ ] `PaneTabStore`가 세션 내 마크다운 **Diff 탭** 마지막 선택 모드를 기억해 다음 마크다운 **Diff 탭**에 적용하고, 비마크다운 파일에는 `'rendered'`를 차단(`'side-by-side'` 폴백)하며, **보조 창** 이동·복제 시 `viewMode`를 보존한다.
- [ ] `VirtualTabRuntime`이 `viewMode === 'rendered'`인 열린 마크다운 **Diff 탭**에서만 온디맨드로 본문을 로드하고, 불변 대상 LRU 캐시·`stashHash` 정리·가변 대상(`staged`/`unstaged`) 무효화를 처리한다.
- [ ] 마크다운 **Diff 탭** 헤더는 `[원문 좌우 | 원문 인라인 | 렌더링 비교]`, 비마크다운은 `[좌우 비교 | 인라인]`을 표시하며, `렌더링 비교` 모드에서 좌우 전체 마크다운 렌더링·신규/삭제/로딩/오류/바이너리/절단 배너 및 중앙 **분할 구분선**(더블클릭 50:50 복원)이 동작한다.
- [ ] `GitService.diffContents`, `PaneTabStore`, `VirtualTabRuntime`, `GitDiffViewer` 및 인메모리 하네스 테스트가 모두 통과한다.
