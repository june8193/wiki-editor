# 01 — Diff 탭 런타임 통합 및 Git 공통 상한 블롭 디코더 통합

**Spec:** [spec.md](../spec.md)

**What to build:** `VirtualTabRuntime` 내부의 삼중화된 비동기 리소스 파이프라인(패치, 렌더링 본문, 스냅샷)을 단일 캐시/하이드레이션 엔진으로 통합해 **편집기 영역**에 해결된 단일 **Diff 탭** 상태를 제공하고, Git 백엔드 내부의 중복된 상한 블롭 읽기·바이너리 감지·1MB 절단·UTF-8/EUC-KR 자동 디코딩 로직을 비공개 공통 헬퍼로 통합한다.

**Blocked by:** None — can start immediately

**Status:** resolved

- [x] `VirtualTabRuntime` 내부의 패치·렌더링 본문·스냅샷 캐시/재조정/페치 파이프라인이 단일 리소스 엔진으로 통합되어 중복 코드가 제거된다.
- [x] **편집기 영역**이 세 맵을 수동 조인하지 않고 단일 해결된 **Diff 탭** 상태(패치 상태, 선택적 렌더링 본문 상태, 워크스페이스 문서 경로)를 **Diff 뷰어**로 전달한다.
- [x] 온디맨드 `diffContents` 로딩, 불변 LRU 캐시, `stashHash` 정리, 가변(`staged`/`unstaged`) 워킹트리 무효화 동작이 회귀 없이 유지된다.
- [x] Git 백엔드 내부의 Diff와 스냅샷 블롭 읽기가 단일 비공개 공통 상한 블롭 디코더를 공유하며 `GitService` 외부 인터페이스는 변하지 않는다.
- [x] `VirtualTabRuntime` 및 `GitService` 임시 저장소 샌드박스 테스트(`diff`, `diffContents`, `blobSnapshot`)와 타입체크가 모두 통과한다.

## Comments

- Resolved in commit `dd8900559e444710ef34bb3ad257a1dff835c140` (2 review iterations; 166/166 test files, 1,197/1,197 tests passed; Standards & Spec both pass).
