# 02 — 편집기 영역 점프 타깃 채널 단일화

**Spec:** [spec.md](../spec.md)

**What to build:** 4갈래 점프 채널(목차 스크롤·검색 점프·Diff 점프·스냅샷 점프)을 **편집기 영역**별 단일 판별 점프 타깃 상태로 통합해 창 프레임·**편집 공간**·**편집기 영역**의 중간 프롭 배관을 축소합니다.

**Blocked by:** 01-absorb-symbol-and-link-navigation

**Status:** ready-for-agent

- [ ] **편집기 영역**당 4개의 독립된 점프 요청(`scrollRequest`, `searchJumpRequest`, `diffJumpRequest`, `snapshotJumpRequest`)이 단일 판별 점프 타깃 상태로 통합된다.
- [ ] **편집 공간**과 **편집기 영역**의 프롭 **인터페이스**에서 중복 점프/심볼 배관이 제거되고 활성 탭 문맥에 맞는 단일 타깃만 전달된다.
- [ ] `<App />` 편집기·뷰어 통합 심에서 **문서 목차**·**검색 패널**·**Diff 뷰어**·**스냅샷 뷰어** 점프 및 **탐색 히스토리** 복원 E2E 동작이 모두 통과한다.
- [ ] `npm run typecheck`, `npm test`, `npm run build`가 모두 통과한다.
