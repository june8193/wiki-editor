# 03 — 애플리케이션 메뉴 바 키보드 탐색 및 Popover·Anchor 메뉴 전환

**Spec:** [spec.md](../spec.md)

**What to build:** **애플리케이션 메뉴 바**에 Roving Tabindex(단일 `Tab` 스톱)·방향키/`Home`/`End`/`Esc`·`Tab` 이탈 닫기와 네이티브 Popover 드롭다운을 구현한다. 또한 **탭 바**, **폴더 트리**, Git/Compare 트리, 심볼 컨텍스트/후보, 프론트매터 필터 팝오버, 인코딩 메뉴, 터미널 프로필 메뉴 등 오버레이 메뉴·팝오버를 네이티브 Popover API + CSS Anchor Positioning으로 전환하고 수동 `z-index`·좌표 클램핑 코드를 정리하며 `docs/manual.md`를 갱신한다.

**Blocked by:** 02-native-dialog-modal-unification

**Status:** resolved

- [x] **애플리케이션 메뉴 바**의 최상위 트리거가 Roving Tabindex(`0`/`-1`) 단일 `Tab` 스톱으로 동작하고, `ArrowLeft`/`ArrowRight`·`ArrowDown`/`ArrowUp`·`Home`/`End`·`Esc`·`Tab` 이탈 닫기와 열린 메뉴 간 호버/방향키 즉시 전환이 테스트로 검증된다.
- [x] **애플리케이션 메뉴 바** 드롭다운 및 **탭 바**·**폴더 트리**·Git/Compare·심볼·프론트매터·인코딩·터미널 프로필 등 컨텍스트 메뉴·팝오버가 네이티브 Popover API(`popover="auto"`) Top Layer로 열린다.
- [x] 우클릭·요소 기준 메뉴/팝오버에 CSS Anchor Positioning(`position-area`, `position-try` 반전)이 적용되어 수동 좌표 클램핑 및 불필요한 메뉴 `z-index` 적층이 제거된다.
- [x] **애플리케이션 메뉴 바** 키보드 탐색 등 사용자에게 보이는 단축키·동작 변경이 `docs/manual.md`에 반영된다.
- [x] 메뉴·팝오버 관련 전체 테스트와 타입체크·빌드가 모두 통과한다.

## Comments

- Resolved in commit `d9be831` (3 review iterations; Standards & Spec both pass; build passed).
