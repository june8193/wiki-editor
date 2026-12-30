# 02 — Diff 뷰어 원문·렌더링 비교 모드 심 분리 및 폴백 결함 수정

**Spec:** [spec.md](../spec.md)

**What to build:** **Diff 뷰어**를 정규화된 `effectiveViewMode`를 1회 판정하는 얇은 셸 뒤에서 원문 통합 **Diff 뷰어**(`좌우 비교`/`인라인`)와 마크다운 **렌더링 비교** 뷰어로 분리하고, 각 모드의 **문서 내 찾기 바** 검색 어댑터를 분리해 비마크다운 `'rendered'` 폴백 빈 화면 결함과 혼합 검색 결과 누수를 근본적으로 해소한다.

**Blocked by:** 01-unified-diff-tab-runtime-and-blob-decoder

**Status:** resolved

- [x] **Diff 뷰어** 셸이 `effectiveViewMode`를 1회만 정규화하며, 하위 모듈은 정규화된 모드만 받아 원본 `viewMode` 분기 누수가 0건이다.
- [x] 비마크다운 **Diff 탭**에 `viewMode: 'rendered'`가 전달될 때 빈 화면이 아니라 `좌우 비교` 원문 패치·가상 스크롤·검색·분할선이 정상 렌더링되는 회귀 테스트가 추가되어 통과한다.
- [x] 원문 비교(`side-by-side` | `inline`)와 마크다운 **렌더링 비교**(`rendered`)가 별도 하위 모듈과 별도 검색 어댑터로 분리되어 혼합 검색 결과 객체 누수가 제거된다.
- [x] 기존 마크다운 `[원문 좌우 | 원문 인라인 | 렌더링 비교]`, 프론트매터 변경 카드, 변경 블록 이동(`↑`/`↓`), 스크롤 동기화, 절단 배너, **문서 내 찾기 바** 테스트가 모두 통과한다.
- [x] 타입체크와 전체 관련 테스트가 통과한다.

## Comments

- Resolved in commit `fe64c4d` (2 review iterations; 166/166 test files, 1,199/1,199 tests passed; Standards & Spec both pass).
