# 02 — 명시적 메인 창 세션 조립 모듈 도입 및 가변 Ref 브리지 제거

**Spec:** [spec.md](../spec.md)

**What to build:** 단일 호출처 브리지 훅(`useGitSession`, `useMainWorkspaceLifecycle`)과 렌더 중 가변 Ref 협력자 재할당을 명시적 협력자 순서로 조립되는 단일 **메인 창** 세션 **모듈**로 통합합니다.

**Blocked by:** 01-absorb-common-window-frame-concerns

**Status:** ready-for-agent

- [ ] **메인 창**의 워크스페이스 수명주기, Git 세션, **폴더 트리**, 편집기 워크스페이스 협력자 연결이 렌더 중 `collaboratorsRef.current` 재할당 없이 명시적 조립 **모듈**로 통합된다.
- [ ] 단일 호출처 브리지 훅(`useGitSession`, `useMainWorkspaceLifecycle`) 및 `refreshConfigDocRef` 우회가 제거된다.
- [ ] `메인 창 세션 조립 모듈 공개 인터페이스 심`에서 시작 복원, 워크스페이스 전환, Git 변경 중 자동 저장 일시 중지, 닫기 flush 순서 불변식이 검증된다.
- [ ] `npm run typecheck`, `npm test`, `npm run build`가 모두 통과한다.
