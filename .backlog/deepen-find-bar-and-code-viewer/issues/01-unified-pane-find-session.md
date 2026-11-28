# 01 — 편집기 영역 찾기 세션 모듈 통합

**Spec:** [spec.md](../spec.md)

**What to build:** 3개로 분산된 **문서 내 찾기 바** 훅의 이중 상태·매치 커서 스테핑·포커스 논스·선택 리더 등록을 단일 **편집기 영역** 찾기 세션 **모듈**로 통합하고, 각 뷰어는 얇은 매치 추출 **어댑터**만 제공합니다.

**Blocked by:** None — can start immediately

**Status:** ready-for-agent

- [ ] 찾기 상태, 매치 커서 클램핑·순환, 정규식 컴파일 오류, 포커스 논스 소비, `Ctrl+F`/`Enter`/`Esc` 단축키 처리를 담당하는 단일 **편집기 영역** 찾기 세션 **모듈**이 구현된다.
- [ ] **문서 편집기**(4개 **에디터 모드**), **Diff 뷰어**, **스냅샷 뷰어**가 중복 `standaloneState` 및 `onRegisterSelectionReader` 콜백 없이 얇은 매치 추출/선택 읽기 **어댑터**만 연결한다.
- [ ] 이미지 미리보기 탭에서 **문서 내 찾기 바**가 비활성·숨김 유지되는 불변식이 보존된다.
- [ ] `편집기 영역 찾기 세션·코드 뷰어 코어 공개 인터페이스 심`과 `<DocumentEditor />`·`<GitDiffViewer />`·`<SnapshotViewer />`·`<App />` 통합 심이 모두 통과한다.
- [ ] `npm run typecheck`, `npm test`, `npm run build`가 모두 통과한다.
