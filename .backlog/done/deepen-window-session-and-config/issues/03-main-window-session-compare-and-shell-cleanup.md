# 03 — 메인 창 세션 Compare 통합 및 얕은 셸 브리지 훅 제거

**Spec:** [spec.md](../spec.md)

**What to build:** `MainWindowSession`에 `CompareSession`, Compare Diff 이전/다음 파일 탐색, 활성 Diff 변경 파일 조회(Compare/Graph/Stash/Git 상태 통합 해석), 외부 입력 동기화를 흡수하고, 단일 호출자 얕은 훅(`useCompareSession`, `useVirtualTabRuntime` 래퍼)을 삭제하며 `useEditorWorkspace`의 통과 계층을 축소해 **메인 창** 셸을 얇은 뷰 바인딩으로 정리한다.

**Blocked by:** 02-shared-window-session-and-auxiliary-session

**Status:** resolved

- [x] `MainWindowSession`이 `CompareSession`, Compare Diff 탐색·캐시, 활성 변경 파일 조회, 외부 입력 동기화를 내부 소유해 **메인 창** 셸이 4개 내부 상태 구조를 직접 읽지 않는다.
- [x] 단일 호출자 얕은 훅(`useCompareSession`, `useVirtualTabRuntime` 래퍼)이 삭제되고 `useEditorWorkspace`의 대규모 통과 객체가 제거된다.
- [x] **메인 창** 셸이 단일 세션 인터페이스를 구독하는 얇은 뷰 바인딩으로 정리되며 교차 스토어 `useEffect` 브리지가 제거된다.
- [x] 세션 공개 인터페이스 테스트(Compare Diff 순회, 변경 파일 우선순위, 워크스페이스 전환 초기화 포함)가 React 셸 마운트 없이 직접 통과하고, 기존 멀티 창·Compare·Git·심볼 탐색 통합 테스트 및 타입체크·빌드가 모두 통과한다.

## Comments

- Resolved in commit `1d65001` (3 review iterations; Standards & Spec both pass; build passed).
