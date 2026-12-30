# 01 — 전역 설정 스토어(`ConfigStore`) 및 전역 설정 패널 심화

**Spec:** [spec.md](../spec.md)

**What to build:** 필드별 래퍼 10개로 흩어진 전역 설정 컨트롤러를 단일 낙관적 패치 갱신(순서 보장·실패 롤백·외부 브로드캐스트 동기화 포함)과 즐겨찾기/최근 워크스페이스 도메인 동작을 제공하는 비-React `ConfigStore` 모듈로 심화하고, **전역 설정 패널**의 인터페이스를 설정 스냅샷 + 통합 갱신으로 축소해 **메인 창** 셸의 14개 개별 설정 프롭 전달을 제거한다.

**Blocked by:** None — can start immediately

**Status:** resolved

- [x] 비-React `ConfigStore` 모듈이 낙관적 패치 갱신, 동시 변경 순서 보장, 실패 시 롤백, 외부 설정 변경 브로드캐스트 재조정을 캡슐화하고 React 셸은 `useSyncExternalStore`로 구독한다.
- [x] 기존 단일 필드 토글/세터 래퍼들이 통합 패치 인터페이스로 수렴하고 즐겨찾기·최근 워크스페이스 도메인 동작은 명확히 유지된다.
- [x] **전역 설정 패널**이 개별 설정 값·콜백 나열 대신 설정 스냅샷과 통합 갱신 동작을 받으며 **메인 창**·**보조 창** 셸의 보일러플레이트가 제거된다.
- [x] React 훅 하네스 없이 `ConfigStore` 인터페이스로 동시 변경 순서·롤백·브로드캐스트 동기화를 검증하는 테스트와 기존 **전역 설정 패널**·셸 테스트 및 타입체크가 통과한다.

## Comments

- Resolved in commit `e777915e44d19005556e56d4a13c4307b96b8f56` (2 review iterations; 167/167 test files, 1,207/1,207 tests passed; Standards & Spec both pass).
