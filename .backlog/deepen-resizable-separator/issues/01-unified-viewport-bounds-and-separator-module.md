# 01 — 통합 뷰포트 범위 · 리사이즈 구분선 모듈 구현

**Spec:** [spec.md](../spec.md)

**What to build:** 뷰포트 크기 추적, 픽셀/비율 범위 클램핑, 포인터 드래그·커서 잠금·방향키·더블클릭 초기화·ARIA `separator` 규약을 단일 깊은 리사이즈 구분선 **모듈**로 통합합니다.

**Blocked by:** None — can start immediately

**Status:** ready-for-agent

- [ ] 뷰포트 크기 추적(비양수 값 무시), 동적 상한 계산, 픽셀/비율 클램핑이 단일 범위 **모듈**로 통합된다.
- [ ] 포인터 드래그 세션(커서 잠금·`blur` 해제), 방향키 스텝 조절, 더블클릭 기본값 복원, `role="separator"` ARIA 속성을 일괄 제공하는 단일 깊은 리사이즈 구분선 **모듈**이 구현된다.
- [ ] `리사이즈 구분선·뷰포트 범위 모듈 공개 인터페이스 심`에서 픽셀 모드와 비율 모드(가로/세로) 모두 검증된다.
- [ ] `npm run typecheck`, `npm test`, `npm run build`가 모두 통과한다.
