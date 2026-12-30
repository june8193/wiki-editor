# 01 — 단일 IPC 계약 통합 및 메인 IPC 레지스트리 심화

**Spec:** [spec.md](../spec.md)

**What to build:** 선언적 IPC 계약(`WIKI_IPC_CONTRACT`)을 단일 선언 소스로 삼아 채널 맵과 모든 `Wiki*Api`/`WikiApi` 타입을 파생시켜 이중 선언과 레거시 optional 누수를 제거하고(단위 테스트 부분 스텁 전용 헬퍼 타입 제공), 렌더러 호출부의 불필요한 `?.` 분기를 정리하며, 14개 메인 IPC 핸들러 등록·해제를 단일 메인 IPC 레지스트리 모듈로 통합한다.

**Blocked by:** None — can start immediately

**Status:** resolved

- [x] 채널 맵과 모든 `Wiki*Api`/`WikiApi` 타입이 단일 선언적 계약(`WIKI_IPC_CONTRACT`)에서 파생되고 수동 중복 인터페이스 선언 및 드리프트 보정 래퍼가 제거된다.
- [x] 항상 제공되는 IPC 네임스페이스·메서드의 레거시 optional 누수가 제거되고, 부분 스텁을 쓰는 단위 테스트는 전용 헬퍼 타입으로 명확히 분리된다.
- [x] 프로덕션 렌더러 호출부에서 항상 보장되는 IPC 네임스페이스·메서드의 불필요한 `?.` 분기가 정리된다.
- [x] 14개 메인 IPC 등록·해제가 단일 메인 IPC 레지스트리 모듈로 통합되어 메인 엔트리포인트의 개별 `dispose*Ipc` 보일러플레이트가 제거된다.
- [x] 프리로드 브리지 테스트, 메인 IPC 디스패처/레지스트리 테스트, 전체 타입체크 및 전체 테스트 스위트가 통과한다.

## Comments

- Resolved in commit `6a07b47` (2 review iterations; 171/171 test files, 1,222/1,222 tests passed; Standards & Spec both pass).
