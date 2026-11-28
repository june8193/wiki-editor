# 01 — 선언적 IPC 계약 테이블 및 제네릭 Preload 브리지 도입

**Spec:** [spec.md](../spec.md)

**What to build:** 105개 IPC 채널의 선언적 계약 테이블과 제네릭 Preload 브리지 생성기를 도입해 수동 `ipcRenderer.invoke` 매핑(80여 개 타입 단언)과 얕은 패스스루 단위 테스트를 대체합니다.

**Blocked by:** None — can start immediately

**Status:** ready-for-agent

- [ ] 기존 채널 문자열과 `WikiApi` 형태를 유지한 채 채널별 요청/응답/이벤트 타입을 연결하는 선언적 IPC 계약이 정의된다.
- [ ] Preload 브리지가 수동 `as Promise<...>` 단언 80여 개 대신 제네릭 계약 생성기로 파생된다.
- [ ] `선언적 IPC 계약·프리로드·메인 디스패처 통합 심`에서 채널 라우팅, 이벤트 구독/해제, `window.role` 쿼리 해석, 파일 경로 추출 가드가 검증된다.
- [ ] `npm run typecheck`, `npm test`, `npm run build`가 모두 통과한다.
