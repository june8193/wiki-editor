# 01 — 탭 바 좌측 히스토리 버튼 제거 및 키보드/마우스 탐색 이벤트 격리

**Spec:** [spec.md](../spec.md)

**What to build:** **탭 바** 좌측의 `←`/`→` **탐색 히스토리** 버튼을 제거하고 편집기 창 프레임부터 **탭 바**까지의 미사용 `history`/`onGoBack`/`onGoForward` prop 배선과 전용 스타일을 정리합니다. 동시에 `Alt+←`/`Alt+→` 및 마우스 측면 뒤로/앞으로 버튼(`button === 3`/`4`) 핸들러에 셸 스코프 가드(`isEventOutsideShell`)를 적용해 **메인 창**과 **보조 창** 간 이벤트 간섭 없이 탐색 히스토리 이동이 동작하도록 완결합니다.

**Blocked by:** None — can start immediately

**Status:** ready-for-agent

- [ ] **탭 바**에 `'이전 위치로 이동'` / `'다음 위치로 이동'` 버튼(`←`/`→`) 및 `.pane-history-controls` 영역이 렌더링되지 않으며, 편집기 창 프레임·패널 뷰·워크스페이스 컴포넌트의 미사용 `history` / `historyByPane` / `onGoBack` / `onGoForward` prop 배선과 미사용 CSS 규칙이 제거됩니다.
- [ ] **탐색 히스토리**의 핵심 상태(`PaneNavigationCoordinator`의 `historyByPane`)와 `Alt+←`/`Alt+→` 단축키 및 마우스 측면 뒤로/앞으로 버튼(`MouseEvent.button === 3`/`4`) 탐색 동작은 그대로 유지됩니다.
- [ ] `Alt+←`/`Alt+→` 키다운 및 마우스 측면 버튼 마우스업 리스너에 `isEventOutsideShell` 가드가 적용되어, **메인 창**과 **보조 창**이 동시에 마운트된 환경에서도 이벤트가 발생한 창에서만 **탐색 히스토리** 이동이 실행됩니다.
- [ ] 단일 창 및 멀티 윈도우 `<App />` 통합 테스트가 **탭 바** 히스토리 버튼 부재, `Alt+←`/`Alt+→` 뒤로·앞으로 복귀, 워크스페이스 전환 시 히스토리 초기화, 그리고 다중 창 간 이벤트 비간섭을 검증합니다.
- [ ] 도메인 용어집(**보조 창**, **탭 바**, **탐색 히스토리**)과 사용자 매뉴얼의 탐색 히스토리 안내가 버튼 제거 상태에 맞게 갱신됩니다.
- [ ] `npm run typecheck`, `npm test`, `npm run build`가 모두 통과합니다.
