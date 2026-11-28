# 03 — 탭 kind 분기 및 패스스루 배관 제거

**Spec:** [spec.md](../spec.md)

**What to build:** 창 프레임·**편집 공간**·**편집기 영역**·**탭 바** 전반의 `diffsByKey`/`snapshotsByKey` 패스스루 배관과 산발적 `tab.kind` 분기를 제거하고, 얕은 테스트를 공개 **인터페이스** 심 검증으로 대체합니다.

**Blocked by:** 02-polymorphic-tab-descriptor

**Status:** ready-for-agent

- [ ] 창 프레임과 **편집 공간** 사이의 `buildPaneWorkspaceProps`·`diffsByKey`·`snapshotsByKey` 다단계 패스스루 배관이 제거되고, **편집기 영역**과 **탭 바**가 다형성 디스크립터 및 가상 탭 런타임 뷰 모델을 직접 소비한다.
- [ ] **메인 창**·**보조 창** 셸, 창 프레임, **탭 바**에서 중복되던 `tab.kind` 분기 및 파일명/라벨 조합 코드가 제거된다.
- [ ] `<App />` 멀티윈도우 통합 심에서 **메인 창**↔**보조 창** 가상 탭 분리·드래그 이동·재병합·프리뷰/고정·로컬 파일 열기 E2E 동작이 모두 통과한다.
- [ ] `npm run typecheck`, `npm test`, `npm run build`가 모두 통과한다.
