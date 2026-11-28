# 03 — 인메모리 테스트 하네스 공유 코어 및 계약 어댑터 정렬

**Spec:** [spec.md](../spec.md)

**What to build:** 인메모리 테스트 하네스의 인코딩·경로 검증 및 IPC **구현**을 프로덕션 공유 코어와 선언적 계약 **어댑터**로 정렬합니다.

**Blocked by:** 02-generic-main-ipc-dispatcher

**Status:** ready-for-agent

- [ ] 인메모리 테스트 하네스에 중복 구현된 텍스트 인코딩(UTF-8/EUC-KR/CP949) 및 경로 검증 로직이 프로덕션 공유 코어 **모듈**을 직접 재사용하도록 교체된다.
- [ ] 인메모리 하네스가 선언적 IPC 계약 타입에 맞춰 정합성을 컴파일 타임에 검증받는다.
- [ ] `<App />` 인메모리 멀티윈도우 통합 심의 전체 테스트 스위트(인코딩, 멀티윈도우, Git, 검색, 프론트매터, 심볼 내비게이션)가 모두 통과한다.
- [ ] `npm run typecheck`, `npm test`, `npm run build`가 모두 통과한다.
