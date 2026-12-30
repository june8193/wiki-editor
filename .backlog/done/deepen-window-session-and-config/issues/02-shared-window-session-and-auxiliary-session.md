# 02 — 공유 코어 창 세션 조립 및 보조 창 세션 대칭 도입

**Spec:** [spec.md](../spec.md)

**What to build:** **메인 창**과 **보조 창**이 공유하는 코어 창 세션 조립 모듈(`EditorWorkspaceStores`·통합 인코딩 재열기/손실 저장 **확인 다이얼로그**·`VirtualTabRuntime`·직접 연결된 `PaneNavigationCoordinator`)을 구축하고, `AuxiliaryWindowSession`을 대칭 도입해 **보조 창**의 흩어진 수명주기·워크스페이스 루트 도출·초기 컨텍스트 로딩을 캡슐화하며 `EditorWindowFrame`의 `setRuntimeContext` React `useEffect` 순환 주입을 제거한다.

**Blocked by:** 01-config-store-and-settings-panel-deepening

**Status:** resolved

- [x] 코어 창 세션 조립 모듈이 `EditorWorkspaceStores`, `VirtualTabRuntime`, `PaneNavigationCoordinator`를 React 밖에서 직접 인프로세스 연결한다.
- [x] 인코딩 재열기 **확인 다이얼로그**와 손실 저장 **확인 다이얼로그** 오케스트레이션이 코어 세션 계층 한곳으로 통합되어 **메인 창**·**보조 창**이 동일 규칙을 공유한다.
- [x] `EditorWindowFrame`이 `useEffect`로 `PaneNavigationCoordinator.setRuntimeContext`를 순환 주입하는 코드가 제거된다.
- [x] `AuxiliaryWindowSession`이 분리 탭 기반 워크스페이스 루트 도출, 초기 컨텍스트 로딩, 가상 탭 수명주기를 소유하고 **보조 창** 셸이 이를 얇게 구독한다.
- [x] 세션 인터페이스 테스트 및 멀티 창 통합 테스트(**보조 창** 분리/이동·가상 탭·심볼 탐색·인코딩 보호)와 타입체크가 통과한다.

## Comments

- Resolved in commit `1d45f3f9bc3ee618fd28179440cda7f7f15e8735` (3 review iterations; 170 test files / 1,216 tests; Standards & Spec both pass).
