# 01 — 폴더 트리 Untracked 파일·폴더 시각 구분 및 실시간 동기화

**Spec:** [spec.md](../spec.md)

**What to build:** 기존 `GitStatus.untracked` 정보를 기반으로 **폴더 트리**의 Git 데코레이션 순수 해석 모듈과 `FolderTreeSidebar` 렌더링·테마 스타일을 구축하고 **메인 창**의 `GitSession` 상태와 연결하여, 미추적(Untracked) 파일은 초록색 이름 + 우측 끝 `U` 배지로, 미추적 파일을 하나 이상 포함한 상위 폴더는 초록색 이름 + 우측 끝 초록 점(`•`)으로 표시되며 파일 생성·Stage·Commit·워크스페이스 전환 시 실시간 동기화되는 E2E 경로를 완성합니다.

**Blocked by:** None — can start immediately

**Status:** ready-for-agent

- [ ] Git 저장소에서 미추적(Untracked) 파일이 **폴더 트리**에 `--git-status-added`(초록) 이름과 우측 끝 `U` 배지로 표시된다.
- [ ] 하위에 미추적 파일이 1개 이상 있는 모든 상위 폴더가 `--git-status-added`(초록) 이름과 우측 끝 초록 점(`•`)으로 표시된다.
- [ ] 미추적 파일이 현재 활성 탭(`is-active-file`)인 경우 활성 강조색을 유지하면서 `U` 배지가 함께 표시된다.
- [ ] 비-Git 워크스페이스와 빈 폴더에서는 Untracked 시각 표시가 나타나지 않는다.
- [ ] 워크스페이스가 Git 저장소의 하위 디렉토리(`repoRoot !== workspaceRoot`)인 경우 및 Windows 경로 대소문자/구분자 차이에도 정확히 매칭된다.
- [ ] 각 표시 행에 상태 설명 툴팁(`title`) 및 접근성 정보가 제공되며 라이트/다크 테마 모두에서 가독성이 유지된다.
- [ ] 파일 생성·Stage·Unstage·Commit·워크스페이스 전환 등 `GitSession` 상태 변경 시 수동 새로고침 없이 **폴더 트리** 표시가 즉시 갱신된다.
- [ ] 폴더 트리 데코레이션 순수 해석 단위 테스트와 인메모리 하네스 기반 통합 테스트가 추가되어 통과한다.
