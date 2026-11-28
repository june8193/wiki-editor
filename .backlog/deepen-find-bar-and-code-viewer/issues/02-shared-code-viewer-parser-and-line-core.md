# 02 — 공용 코드 뷰어 파서 · 줄 렌더링 코어 모듈 통합

**Spec:** [spec.md](../spec.md)

**What to build:** **Diff 뷰어**·**스냅샷 뷰어**·**문서 목차**에 3중 복제된 Lezer 비동기 파서 로딩 상태 머신과 심볼 호버 줄 렌더링을 공용 코드 뷰어 코어 **모듈**로 통합합니다.

**Blocked by:** None — can start immediately

**Status:** ready-for-agent

- [ ] 파일 경로별 Lezer 파서 동기/비동기 해석 및 경로 전환 시 이전 비동기 결과 무시(`cancelled`) 가드를 캡슐화한 공용 파서 해석 **모듈**이 구현된다.
- [ ] **Diff 뷰어**, **스냅샷 뷰어**, **문서 목차**의 중복 파서 로딩 `useEffect`/`useState`가 제거되고 공용 **모듈**을 사용한다.
- [ ] 코드 줄 구문 강조, 심볼 호버 하이라이트, 찾기 일치 강조를 결합하는 공통 줄 렌더링 코어가 통합된다.
- [ ] `편집기 영역 찾기 세션·코드 뷰어 코어 공개 인터페이스 심`과 `<GitDiffViewer />`·`<SnapshotViewer />`·`<DocumentOutlinePanel />` 통합 테스트가 통과한다.
- [ ] `npm run typecheck`, `npm test`, `npm run build`가 모두 통과한다.
