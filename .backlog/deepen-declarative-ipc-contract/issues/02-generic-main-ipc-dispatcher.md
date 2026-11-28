# 02 — 제네릭 Main IPC 디스패처 및 핸들러 등록부 단순화

**Spec:** [spec.md](../spec.md)

**What to build:** 선언적 계약 기반 Main 핸들러 디스패처(발신 창 세션 해석·활성 워크스페이스 루트 검증 내장)를 도입해 13개 핸들러 등록부의 1:1 포워딩 보일러플레이트를 정리합니다.

**Blocked by:** 01-declarative-ipc-contract-and-preload

**Status:** ready-for-agent

- [ ] 세션 해석 및 활성 워크스페이스 루트 일치 검증을 공통으로 처리하는 제네릭 Main IPC 디스패처가 구현된다.
- [ ] 워크스페이스·Git·버퍼·프론트매터·터미널·창 IPC 등록부가 공통 디스패처와 선언적 계약 바인딩을 사용해 1:1 포워딩 보일러플레이트를 축소한다.
- [ ] `선언적 IPC 계약·프리로드·메인 디스패처 통합 심`에서 발신 창 세션 격리 및 잘못된 워크스페이스 경로 거부 보안 불변식이 모두 통과한다.
- [ ] `npm run typecheck`, `npm test`, `npm run build`가 모두 통과한다.
