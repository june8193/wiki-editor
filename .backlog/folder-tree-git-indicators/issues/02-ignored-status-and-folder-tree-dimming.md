# 02 — Git Ignored 상태 수집, 폴더 트리 흐림 표시 및 문서 갱신

**Spec:** [spec.md](../spec.md)

**What to build:** `GitService` 상태 조회에 `--ignored=matching`을 추가하고 Porcelain v2 파서와 `GitStatus` 계약을 확장하여 `.gitignore`로 무시된 파일·폴더 목록을 수집한 뒤, **폴더 트리**에서 무시된 파일·폴더 및 그 하위 항목 전체를 흐리게(muted + 약한 opacity) 표시하고 공식 어휘(`CONTEXT.md`) 및 사용자 매뉴얼(`docs/manual.md`)을 갱신합니다.

**Blocked by:** 01-untracked-folder-tree-indicators

**Status:** ready-for-agent

- [ ] `GitService.status`가 `--ignored=matching`을 사용해 `.gitignore`로 무시된 파일과 폴더(`! <path>`)를 `GitStatus.ignored`로 반환하며, 대규모 무시 폴더는 디렉토리 단위로 수집된다.
- [ ] `GitStatus.ignored` 항목은 `getGitChangedCount`, **액티비티 바** 변경 파일 수 배지, **Changes 섹션** 목록 및 Discard/Stash 대상에 포함되지 않는다.
- [ ] **폴더 트리**에서 Ignored 파일과 폴더, 그리고 Ignored 폴더를 펼쳤을 때의 모든 하위 항목이 흐리게(muted + 낮은 opacity) 표시된다.
- [ ] Ignored 파일이 현재 활성 탭인 경우 `--accent-color`와 상향된 opacity로 가독성이 유지된다.
- [ ] 비-ASCII/공백이 포함된 무시 경로, 저장소 하위 디렉토리 워크스페이스, `.gitignore` 수정 후 자동 갱신 시나리오가 정상 동작한다.
- [ ] 임시 Git 샌드박스 통합 테스트, 폴더 트리 데코레이션 단위 테스트, 인메모리 하네스 통합 테스트가 추가되어 통과한다.
- [ ] `CONTEXT.md`의 **폴더 트리** 설명과 `docs/manual.md`에 Git 미추적·무시 항목 시각 구분 안내가 반영된다.
