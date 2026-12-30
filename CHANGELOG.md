# Changelog

모든 주요 변경사항은 이 파일에 기록됩니다.
이 프로젝트는 [Semantic Versioning](https://semver.org/lang/ko/) 및 [Keep a Changelog](https://keepachangelog.com/ko/1.1.0/) 표준을 준수합니다.

---

## [1.18.0] - 2026-12-30

### Added
- 모던 웹 UI·접근성 현대화 및 프로덕션 렌더러 CSP 추가: Electron 45 단일 Chromium 런타임 정책을 `GEMINI.md`에 명문화하고 jsdom 테스트 셋업에 경량 `<dialog>`/`popover` 스텁을 추가, 프로덕션 렌더러에 실용적 엄격 CSP(`default-src 'self'`, `script-src 'self'`, `style-src 'self' 'unsafe-inline'`, `img-src 'self' wiki-asset: data: blob:`, `font-src 'self' data:`, `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'`)를 개발 모드(Vite HMR)와 분리 적용, 6개 모달·**확인 다이얼로그**(확인 다이얼로그·전역 설정 패널·스키마 관리 모달·심볼 검색 팔레트·Stash 입력·매뉴얼)를 네이티브 `<dialog>` Top Layer(`closedby`, `overscroll-behavior: contain`)로 통합하고 위험(`danger`) 확인 다이얼로그(파일/폴더 삭제 포함)의 기본 포커스를 `취소` 버튼으로 이동, **애플리케이션 메뉴 바** Roving Tabindex 단일 `Tab` 스톱·방향키/`Home`/`End`/`Esc`/`Tab` 이탈 닫기 및 호버 즉시 전환을 도입하고 컨텍스트 메뉴·팝오버를 네이티브 Popover API + CSS Anchor Positioning(`AnchoredPopover`)으로 전환(수동 `z-index`·좌표 클램핑 제거), Git 커밋 입력 `field-sizing: content` 전환, 업데이트 배너 네이티브 `<progress max={100}>` 및 `prefers-reduced-motion` 대응, `<meta name="color-scheme" content="light dark">`·`light-dark()` 토큰 통합·`accent-color`·`scrollbar-color` 적용 및 `docs/manual.md` 갱신 ([상세 스펙](.backlog/done/modern-web-ui-and-csp/spec.md), [티켓 01](.backlog/done/modern-web-ui-and-csp/issues/01-runtime-policy-csp-and-css-form-motion.md), [티켓 02](.backlog/done/modern-web-ui-and-csp/issues/02-native-dialog-modal-unification.md), [티켓 03](.backlog/done/modern-web-ui-and-csp/issues/03-app-menus-and-popover-context-menus.md))

### Changed
- **Diff 탭 런타임 통합 및 뷰어 모드 심 분리**: `VirtualTabRuntime` 내부의 패치·렌더링 본문·스냅샷 캐시/하이드레이션 파이프라인을 단일 리소스 엔진으로 통합해 해결된 `diffTabsByKey` 상태를 제공하고, Git 백엔드 내부의 Diff·스냅샷 블롭 읽기를 단일 공통 상한 블롭 디코더(`decodeCappedGitBlob`/`readCatFileBlobDecoded`)로 통합했으며, `GitDiffViewer`를 `effectiveViewMode` 1회 정규화 셸 아래 원문(`GitDiffSourceViewer`)과 렌더링(`GitDiffRenderedViewer`) 뷰어 및 분리된 검색 어댑터로 분할 ([상세 스펙](.backlog/done/deepen-diff-runtime-and-viewer/spec.md), [티켓 01](.backlog/done/deepen-diff-runtime-and-viewer/issues/01-unified-diff-tab-runtime-and-blob-decoder.md), [티켓 02](.backlog/done/deepen-diff-runtime-and-viewer/issues/02-split-diff-viewer-mode-seam-and-fallback-fix.md))
- **메인 창·보조 창 세션 조립 및 전역 설정 스토어 심화**: 비-React `ConfigStore`(낙관적 패치 갱신·동시 변경 순서 보장·롤백·외부 브로드캐스트 재조정)를 도입하고 `SettingsPanel` 인터페이스를 스냅샷 + 통합 갱신으로 축소했으며, 공유 `CoreWindowSession`·`AuxiliaryWindowSession` 대칭 도입 및 인코딩 재열기/손실 저장 확인 오케스트레이션 통합으로 `EditorWindowFrame`의 `setRuntimeContext` 순환 `useEffect`를 제거하고, `MainWindowSession`에 `CompareSession`·Diff 파일 순회/캐시·활성 변경 파일 조회·외부 입력 동기화를 흡수하며 단일 호출자 얕은 훅(`useCompareSession`, `useVirtualTabRuntime` 래퍼)을 삭제하고 `useEditorWorkspace` 통과 계층을 슬림화 ([상세 스펙](.backlog/done/deepen-window-session-and-config/spec.md), [티켓 01](.backlog/done/deepen-window-session-and-config/issues/01-config-store-and-settings-panel-deepening.md), [티켓 02](.backlog/done/deepen-window-session-and-config/issues/02-shared-window-session-and-auxiliary-session.md), [티켓 03](.backlog/done/deepen-window-session-and-config/issues/03-main-window-session-compare-and-shell-cleanup.md))
- **단일 IPC 계약 통합 및 인메모리 루프백 하네스 심화**: `WIKI_IPC_CONTRACT` 단일 소스에서 채널 맵과 모든 `Wiki*Api`/`WikiApi` 타입을 파생해 레거시 optional 및 불필요한 `?.` 분기를 제거(`WikiApiPartialStub` 분리)하고 14개 메인 IPC 등록·해제를 `registerMainIpc` 단일 레지스트리(원자적 롤백·멱등 해제)로 통합했으며, 인메모리 `IpcMain`/`IpcRenderer` 루프백 어댑터를 도입해 `inMemoryWikiHarness`가 실제 `createWikiApi → 루프백 → registerMainIpc` 경로와 보안 가드(`requireMainSession`, `assertActiveWorkspaceRoot` 등)를 통과하도록 전환 ([상세 스펙](.backlog/done/deepen-ipc-contract-and-loopback-harness/spec.md), [티켓 01](.backlog/done/deepen-ipc-contract-and-loopback-harness/issues/01-single-source-ipc-contract-and-main-registry.md), [티켓 02](.backlog/done/deepen-ipc-contract-and-loopback-harness/issues/02-in-memory-ipc-loopback-harness-migration.md))

### Fixed
- 비마크다운 **Diff 탭**에 `viewMode: 'rendered'`가 전달될 때 빈 화면이 렌더링되던 폴백 결함을 수정해 `좌우 비교` 원문 패치·가상 스크롤·분할선·찾기 바가 정상 표시되도록 개선
- 메인 IPC `syncWindowTabs` 핸들러(`registerBufferIpc`)가 `nonBufferTabCount`를 누락해 Diff/스냅샷 탭 재병합 시 보조 창 자동 닫기가 동작하지 않던 버그 수정

## [1.17.0] - 2026-12-13

### Added
- 마크다운(`.md`, `.markdown`) **Diff 탭** `렌더링 비교` 모드 추가: 마크다운 Diff 헤더 `[원문 좌우 | 원문 인라인 | 렌더링 비교]` 토글 및 세션 마지막 모드 기억(비마크다운은 기존 `[좌우 비교 | 인라인]` 유지·보조 창 이동/복제 보존), 5종 Diff 소스(`staged`·`unstaged`·`commit`·`stash`·`branch-compare`) 온디맨드 본문 조회(`git:diffContents`, EUC-KR/CP949 자동 폴백·바이너리/1MB 절단 가드·불변 LRU 캐시), 변경 전/후 전체 문서 좌우 렌더링(GFM·코드 하이라이트·Mermaid 다이어그램·로컬 이미지), 블록·단어 단위 변경 하이라이트, 접이식 YAML 프론트매터 변경 카드, 변경 블록 순회(`↑`/`↓`), 좌우 스크롤 동기화 토글, 분할 구분선 조절 및 `Ctrl+F` 양쪽 동시 찾기 지원 ([상세 스펙](.backlog/done/markdown-diff-render-preview/spec.md), [티켓 01](.backlog/done/markdown-diff-render-preview/issues/01-diff-contents-backend-and-rendered-view.md), [티켓 02](.backlog/done/markdown-diff-render-preview/issues/02-rendered-block-word-diff-and-frontmatter-card.md), [티켓 03](.backlog/done/markdown-diff-render-preview/issues/03-rendered-scroll-sync-and-in-document-find.md), [티켓 04](.backlog/done/markdown-diff-render-preview/issues/04-markdown-diff-docs-and-context-update.md))
- 탭 바 우클릭 컨텍스트 메뉴 일괄 닫기 추가: `'다른 탭 모두 닫기'`(단일 탭 시 비활성화) 및 `'모든 탭 닫기'` 액션, `PaneTabStore.closeTabs` 원자적 다중 닫기 및 분할 화면 승격/해제, 마지막 참조인 미저장 문서 버퍼 포함 시 1회 확인 다이얼로그(`모두 저장 후 닫기`·`버리고 닫기`·`취소`) 보호 및 보조 창 0탭 자동 종료 연동 ([상세 스펙](.backlog/done/tab-bar-cleanup-and-batch-close/spec.md), [티켓 02](.backlog/done/tab-bar-cleanup-and-batch-close/issues/02-tab-context-menu-batch-close.md))

### Changed
- 탭 바 좌측의 탐색 히스토리 `←`/`→` 버튼을 제거해 탭 영역을 단순화하고, `Alt+←`/`Alt+→` 및 마우스 측면 뒤로/앞으로 버튼 탐색에 창 셸 스코프 격리를 적용해 메인·보조 창 간 이벤트 간섭을 차단 ([티켓 01](.backlog/done/tab-bar-cleanup-and-batch-close/issues/01-remove-tab-bar-history-buttons.md))

## [1.16.1] - 2026-12-06

### Changed
- Windows NSIS 설치 및 자동 업데이트를 원클릭 무음 설치·자동 재실행 방식으로 전환: `package.json`의 NSIS 설정을 `oneClick: true`로 변경하고(`allowToChangeInstallationDirectory` 제거), `AutoUpdateService.quitAndInstall`이 `quitAndInstall(true, true)`를 호출해 설치 마법사 없이 조용히 업데이트 후 앱을 자동 재실행하도록 개선 및 사용자 매뉴얼(`docs/manual.md`) 갱신

## [1.16.0] - 2026-12-06

### Added
- 탐색기 폴더 트리 Git 미추적(Untracked)·무시(Ignored) 항목 시각 구분 기능 추가: `GitService` 상태 조회(`--ignored=matching`) 및 Porcelain v2 파서 확장을 통해 `.gitignore`로 무시된 파일·폴더와 그 하위 항목 전체를 흐리게(muted + 낮은 opacity, 활성 파일은 강조색·상향된 opacity로 가독성 유지) 표시하고, 미추적 파일은 초록색 이름과 우측 `U` 배지, 미추적 파일을 포함한 상위 폴더는 초록색 이름과 우측 초록 점(`•`)으로 표시하며 `GitSession` 상태 변경 시 실시간 동기화·저장소 하위 디렉토리 워크스페이스·라이트/다크 테마·툴팁/접근성 지원 (`ignored` 항목은 변경 파일 수 배지 및 Changes 섹션 대상에서 제외) ([상세 스펙](.backlog/done/folder-tree-git-indicators/spec.md), [티켓 01](.backlog/done/folder-tree-git-indicators/issues/01-untracked-folder-tree-indicators.md), [티켓 02](.backlog/done/folder-tree-git-indicators/issues/02-ignored-status-and-folder-tree-dimming.md))

## [1.15.1] - 2026-12-05

### Fixed
- GitHub Actions 릴리즈 워크플로우(`.github/workflows/release.yml`)에서 `electron-builder` 병렬 업로드 중 중복 GitHub Release가 생성되어 릴리즈 노트 첨부(`gh release edit`)가 실패하던 레이스 컨디션 수정

## [1.15.0] - 2026-12-05

### Added
- Windows NSIS 설치 마법사 패키징, GitHub Actions 자동 배포 파이프라인 및 백그라운드 자동 업데이트 기능 추가: 사용자별 NSIS 인스톨러(`npm run build:win`, 설치 경로 선택·바탕화면/시작메뉴 바로가기·제어판 제거), `v*` 태그 푸시 시 검증·`CHANGELOG.md` 릴리즈 노트 추출·GitHub Releases 공개 업로드 워크플로우(`.github/workflows/release.yml`), `electron-updater` 기반 백그라운드 자동 업데이트 확인/다운로드 및 `autoCheckUpdates` 전역 설정 토글(다중 창 동기화), 메인 창 상단 슬림 업데이트 배너(`UpdateBanner`)·`Help > 업데이트 확인...` 수동 확인·재시작 설치 전 모든 창 미저장 문서 버퍼 보호 지원 ([상세 스펙](.backlog/done/installer-packaging-auto-update/spec.md), [티켓 01](.backlog/done/installer-packaging-auto-update/issues/01-nsis-installer-packaging-and-ci-release.md), [티켓 02](.backlog/done/installer-packaging-auto-update/issues/02-auto-update-service-ipc-and-config.md), [티켓 03](.backlog/done/installer-packaging-auto-update/issues/03-auto-update-banner-help-menu-and-docs.md))

### Changed
- `README.md`에 수동 Windows 인스톨러 빌드 명령(`npm run build:win`) 및 산출물 안내 추가

### Fixed
- 내장 터미널(`TerminalPanel`)에서 `Ctrl+V`로 붙여넣기 시 내용이 중복 입력되던 문제 수정

## [1.14.0] - 2026-11-29

### Added
- 주기적 백그라운드 Git Fetch(`git fetch --prune`) 및 원격 수신 표시 기능 추가: 전역 설정(`gitAutoFetch` 기본 활성화, `gitAutoFetchIntervalMs` 기본 3분·최소 30초, 설정 패널 토글 및 주기 선택기 1/3/5/10/30분·다중 창 즉시 반영), 워크스페이스 열기·창 활성 주기·포커스/가시성 복귀 쿨다운 기반 비차단 자동 Fetch(수동 Git 조작 및 오래된 응답 경합 방지, 원격 미설정 로컬 저장소 자동 건너뜀), 백그라운드 실패 시 오류 배너 대신 Git 패널 헤더 `CloudOff` 경고 아이콘 및 호버/클릭 상세 팝오버(발생 시각·사유·`지금 재시도`), 원격 신규 커밋(`behind > 0`) 감지 시 액티비티 바 Git 아이콘 우상단 원격 수신 인디케이터(`↓`) 및 툴팁(`원격 커밋 ↓N`) 표시 지원 ([상세 스펙](.backlog/done/periodic-git-fetch/spec.md), [티켓 01](.backlog/done/periodic-git-fetch/issues/01-config-and-git-fetch-backend.md), [티켓 02](.backlog/done/periodic-git-fetch/issues/02-auto-fetch-scheduler-and-failure-ui.md), [티켓 03](.backlog/done/periodic-git-fetch/issues/03-activity-bar-remote-indicator-and-docs.md))

## [1.13.1] - 2026-11-29

### Changed
- **선언적 IPC 계약 브리지 및 Main 디스패처 통합**: 105개 IPC 채널의 단일 선언적 계약(`WIKI_IPC_CONTRACT`)으로부터 제네릭 Preload 브리지와 Main IPC 디스패처(발신 창 세션 격리·활성 워크스페이스 루트 검증 내장)를 파생하도록 단순화하고, 인메모리 테스트 하네스의 인코딩(UTF-8/EUC-KR/CP949)·경로 보안 로직 및 IPC 어댑터를 프로덕션 공유 코어와 정렬 ([상세 스펙](.backlog/done/deepen-declarative-ipc-contract/spec.md), [티켓 01](.backlog/done/deepen-declarative-ipc-contract/issues/01-declarative-ipc-contract-and-preload.md), [티켓 02](.backlog/done/deepen-declarative-ipc-contract/issues/02-generic-main-ipc-dispatcher.md), [티켓 03](.backlog/done/deepen-declarative-ipc-contract/issues/03-align-inmemory-harness-adapter.md))
- **편집기·Diff·스냅샷 공용 찾기 세션 및 코드 뷰어 코어 통합**: `usePaneFindSession`으로 편집기/뷰어 찾기 상태·커서·단축키 세션을 단일화하고, 3곳에 중복되던 Lezer 파서 로더를 `useCodeLanguageParser`로, Diff·스냅샷 줄 구문 강조 및 심볼 호버 렌더링을 `renderCodeViewerLine`·`getLineInteractionProps` 코어로 통합 ([상세 스펙](.backlog/done/deepen-find-bar-and-code-viewer/spec.md), [티켓 01](.backlog/done/deepen-find-bar-and-code-viewer/issues/01-unified-pane-find-session.md), [티켓 02](.backlog/done/deepen-find-bar-and-code-viewer/issues/02-shared-code-viewer-parser-and-line-core.md))
- **편집기 영역 내비게이션 및 점프 타깃 채널 단일화**: 심볼 정의/참조 탐색 및 마크다운 링크 내비게이션과 출발점 캡처를 `PaneNavigationCoordinator`로 흡수하고, 4개로 분산되던 점프 요청 채널을 편집기 영역별 단일 `jumpTargetByPane` 유니온 채널로 통합 ([상세 스펙](.backlog/done/deepen-pane-navigation/spec.md), [티켓 01](.backlog/done/deepen-pane-navigation/issues/01-absorb-symbol-and-link-navigation.md), [티켓 02](.backlog/done/deepen-pane-navigation/issues/02-unify-pane-jump-target-channel.md))
- **뷰포트 범위 계산 및 리사이즈 구분선 모듈 통합**: 공용 `useViewportBounds`와 `ResizableSeparator` 모듈을 도입해 5종 리사이저·분할 구분선(좌/우 사이드바, 터미널, 아코디언 섹션, 편집기 분할, Diff 분할)을 일원화하고 중복 마이크로 모듈·래퍼 컴포넌트를 제거 ([상세 스펙](.backlog/done/deepen-resizable-separator/spec.md), [티켓 01](.backlog/done/deepen-resizable-separator/issues/01-unified-viewport-bounds-and-separator-module.md), [티켓 02](.backlog/done/deepen-resizable-separator/issues/02-migrate-all-resizers-and-delete-micro-modules.md))
- **가상 탭 런타임 및 다형성 탭 디스크립터 도입**: `VirtualTabRuntime`으로 Diff·스냅샷 가상 탭의 비동기 로딩·공용 불변 LRU 캐시·워킹 트리 무효화를 통합하고, `tabDescriptor` 다형성 모듈과 `VirtualTabRuntimeProvider`를 도입해 분산된 `tab.kind` 분기 및 패스스루 배관을 제거 ([상세 스펙](.backlog/done/deepen-virtual-tab-runtime/spec.md), [티켓 01](.backlog/done/deepen-virtual-tab-runtime/issues/01-virtual-tab-hydration-and-cache.md), [티켓 02](.backlog/done/deepen-virtual-tab-runtime/issues/02-polymorphic-tab-descriptor.md), [티켓 03](.backlog/done/deepen-virtual-tab-runtime/issues/03-remove-tab-kind-passthrough-plumbing.md))
- **창 프레임 공통 관심사 내부화 및 명시적 메인 창 세션 모듈 도입**: 오류 배너·확인 다이얼로그·창 닫기 보호·프론트매터 스키마·심볼 팔레트 단축키 억제를 `EditorWindowFrame`/`WindowFrameProvider` 내부로 흡수해 슬롯 인터페이스로 축소하고, 가변 Ref 협력자 배선 및 단일 호출처 브리지 훅을 명시적 조립 모듈 `MainWindowSession`으로 통합 ([상세 스펙](.backlog/done/deepen-window-shell/spec.md), [티켓 01](.backlog/done/deepen-window-shell/issues/01-absorb-common-window-frame-concerns.md), [티켓 02](.backlog/done/deepen-window-shell/issues/02-explicit-main-window-session-module.md))

## [1.13.0] - 2026-11-27

### Added
- 메인 창 및 보조 창 상단 통합 타이틀 바에 현재 워크스페이스 이름 표시 기능 추가: 워크스페이스 열림 시 메인 창은 `<워크스페이스명> - Wiki Editor v{version}`, 보조 창은 `<문서명> - <워크스페이스명> - Wiki Editor v{version}` 형식으로 표시하고 긴 제목에 말줄임(`ellipsis`) 처리를 적용

### Fixed
- 상단 통합 타이틀 바에서 타이틀 오버레이와 메뉴 바의 DOM 순서 및 `-webkit-app-region: no-drag` 처리를 보완해 상단 애플리케이션 메뉴(`File`, `Settings`, `Terminal`, `Help`) 클릭이 정상 동작하도록 수정하고, macOS 환경에서 창 제어 신호등 버튼(`trafficLightPosition`)과 메뉴 바가 겹치지 않도록 좌측 여백 확보

## [1.12.0] - 2026-11-27

### Added
- 코드 심볼 네비게이션, Git 스냅샷 탭, `Ctrl+T` 심볼 검색 팔레트 및 Diff·스냅샷 `Ctrl+F` 찾기 바 추가: 코드 파일·Diff·스냅샷에서 Lezer 기반 심볼 추출 및 우측 사이드바 심볼 아웃라인, `Ctrl+클릭` 정의 이동(다중 후보 팝오버 및 레퍼런스 폴백), `Shift+F12`·우클릭 컨텍스트 메뉴 기반 우측 사이드바 **레퍼런스** 섹션(시점 일치 참조 목록), 읽기 전용 Git 스냅샷 탭 및 편집기 영역별 탐색 히스토리(`Alt+←`/`Alt+→`·마우스 뒤로/앞으로 버튼), 전역 심볼 검색 팔레트(`Ctrl+T`), Diff·스냅샷 뷰어 플로팅 찾기 바(`Ctrl+F`, 가상 스크롤 원거리 매치 점프) 및 보조 창 간 스냅샷·Diff 탭 분리/이동 동기화 지원 ([상세 스펙](.backlog/done/symbol-navigation-diff-search/spec.md), [티켓 01](.backlog/done/symbol-navigation-diff-search/issues/01-code-raw-highlighting-and-symbol-outline.md), [티켓 02](.backlog/done/symbol-navigation-diff-search/issues/02-git-snapshot-blob-and-symbol-search-ipc.md), [티켓 03](.backlog/done/symbol-navigation-diff-search/issues/03-snapshot-tab-history-and-ctrl-click-definition.md), [티켓 04](.backlog/done/symbol-navigation-diff-search/issues/04-right-sidebar-references-and-definition-fallback.md), [티켓 05](.backlog/done/symbol-navigation-diff-search/issues/05-symbol-search-palette-and-diff-snapshot-find.md), [티켓 06](.backlog/done/symbol-navigation-diff-search/issues/06-polish-domain-glossary-and-manual.md))
- Raw 모드 소스코드 신택스 하이라이팅 추가: 23종 주요 언어(`ts`/`tsx`/`js`/`jsx`/`py`/`c`/`cpp`/`go`/`rs`/`java`/`html`/`css`/`scss`/`sass`/`less`/`json`/`jsonc`/`yaml`/`sql`/`sh`/`xml`/`php` 등) 동기 로드 및 `@codemirror/language-data` 기반 추가 언어 지연 로드, `Dockerfile`·`Gemfile` 등 확장자 없는 코드 파일 자동 감지 및 테마 CSS 변수 기반 구문 강조 적용
- Diff 뷰어 좌우 비교(Side-by-Side) 모드 분할 비율 리사이저 추가: 드래그·키보드 방향키(`←`/`→`) 조절, 더블클릭 50% 초기화, 좁은 컨테이너 최소 폭 클램핑, 가상 스크롤 행 높이 재측정(스크롤 위치 유지) 및 파일 전환 시 비율 유지 지원
- 외부 `http://`/`https://` 웹 링크 탐색 및 위지윅·Raw 링크 입력 지원 추가: 공용 HTTP(S) URL 검증 및 `shell:open-external-url` IPC를 통한 시스템 기본 브라우저 열기(Preview·위지윅·Split 일반 클릭, Raw `Ctrl+클릭`), 위지윅 모드 `[텍스트](URL)` 실시간 링크 변환, Raw 모드 `<https://...>` 자동 링크 및 맨 URL `Ctrl+클릭` 지원 ([상세 스펙](.backlog/done/external-web-link-navigation/spec.md), [티켓 01](.backlog/done/external-web-link-navigation/issues/01-external-http-url-shell-ipc-and-navigation.md), [티켓 02](.backlog/done/external-web-link-navigation/issues/02-wysiwyg-markdown-link-typing-and-raw-autolink.md))

### Fixed
- 위지윅(WYSIWYG) 모드 코드블럭 내부에서 `Tab`/`Shift+Tab` 2칸 들여쓰기·내어쓰기(단일 커서 및 다중 줄 선택)와 `Enter` 시 현재 줄 들여쓰기 자동 유지가 동작하도록 수정

## [1.11.0] - 2026-11-26

### Added
- `UTF-8` 및 `EUC-KR`(내부 CP949 코덱) 텍스트 인코딩 지원 추가: 파일 열기·워크스페이스 검색·프론트매터 색인·Git Diff(일반 패치 줄 단위 및 미추적 새 파일 전체 버퍼)에서 엄격 UTF-8 검증 후 EUC-KR 자동 감지 및 인코딩 보존, 에디터 헤더 우측 인코딩 메뉴(`인코딩으로 다시 열기(Reopen)`·`인코딩 변경(변환)`), `EUC-KR` 저장 시 표현 불가 문자 사전 감지(수동 저장 시 `'?'` 대체 확인 다이얼로그, 자동 저장 시 무음 손실 방지 보류 및 오류 배너 안내), `config.json`·`.wiki-editor/frontmatter.json` `UTF-8` 고정 및 다중 창 실시간 동기화 지원 ([상세 스펙](.backlog/done/euc-kr-encoding/spec.md), [티켓 01](.backlog/done/euc-kr-encoding/issues/01-text-encoding-codec-and-workspace-fs.md), [티켓 02](.backlog/done/euc-kr-encoding/issues/02-shared-buffer-encoding-and-ipc.md), [티켓 03](.backlog/done/euc-kr-encoding/issues/03-editor-header-encoding-ui-and-dialogs.md), [티켓 04](.backlog/done/euc-kr-encoding/issues/04-git-diff-euckr-decoding.md), [티켓 05](.backlog/done/euc-kr-encoding/issues/05-encoding-docs-and-context-update.md))
- 모든 Diff 소스(`Compare`, `Changes`, `Graph`, `Stashes`)에 VS Code식 Preview + Pin 다중 Diff 탭 모델 추가: 단일 클릭은 편집기 영역당 최대 1개의 임시 Preview 탭(제목 이탤릭체)을 재사용하고 `Shift+클릭`·더블클릭·우클릭 `새 탭에서 Diff 열기`·탭 바 더블클릭으로 고정(Pinned)하여 여러 Diff 탭 동시 유지, `Compare` Ref/모드 변경 시 고정 여부와 무관하게 열려 있는 `branch-compare` Diff 탭 일괄 갱신·정리 지원 ([상세 스펙](.backlog/done/compare-tree-and-multi-diff-tabs/spec.md), [티켓 02](.backlog/done/compare-tree-and-multi-diff-tabs/issues/02-preview-pin-multi-diff-tabs.md))
- `Compare` 패널 폴더 트리 및 `Git` `Changes` 섹션(리스트·트리) 우클릭 컨텍스트 메뉴 추가: 파일 행에서 `새 탭에서 Diff 열기`·`상대 경로 복사`·`절대 경로 복사`, 폴더 행에서 `상대 경로 복사`·`절대 경로 복사` 지원 ([티켓 03](.backlog/done/compare-tree-and-multi-diff-tabs/issues/03-git-compare-tree-context-menu.md))

### Changed
- `Compare` 패널 및 공통 `Diff 뷰어` 로딩·렌더링 성능 최적화: 저장소 루트 캐싱·`mergeBaseHash` 재사용·`compareSummary` 사전 검증 병렬화 및 단일 `git diff` 통합으로 자식 프로세스 스폰 최소화, 동기 파서 조회·단어 단위 하이라이트 1회 계산·줄 단위 구문 강조 메모이제이션·`React.memo` 리렌더 격리, 대용량 Diff 뷰포트 가상 스크롤(Windowing) 및 파일 전환 시 스크롤 최상단 초기화, 메인·보조 창 불변 Diff(`branch-compare`·`commit`·`stash`) 바운드 LRU 캐시(워크스페이스 전환·Stash 삭제 시 자동 무효화, 워킹 트리 Diff 최신성 유지) 적용 ([상세 스펙](.backlog/done/compare-diff-performance/spec.md), [티켓 01](.backlog/done/compare-diff-performance/issues/01-fast-branch-compare-git-backend.md), [티켓 02](.backlog/done/compare-diff-performance/issues/02-diff-viewer-fast-syntax-and-memo.md), [티켓 03](.backlog/done/compare-diff-performance/issues/03-diff-viewer-virtual-scroll.md), [티켓 04](.backlog/done/compare-diff-performance/issues/04-immutable-diff-lru-cache.md))

### Fixed
- `Compare` 패널 폴더 트리에서 폴더 행 버튼에 기본 회색 배경 음영이 노출되던 스타일 불일치를 `Git` 변경 파일 트리와 동일한 투명 배경·호버/포커스 스타일로 수정 ([티켓 01](.backlog/done/compare-tree-and-multi-diff-tabs/issues/01-fix-compare-folder-shading.md))

## [1.10.0] - 2026-11-25

### Added
- 메인 창 중앙 편집 공간 하단에 내장 통합 터미널(`node-pty` ConPTY + `@xterm/xterm`) 추가: `Terminal` 메뉴(`터미널 토글`, `새 터미널`) 및 단축키(``Ctrl+` `` / ``Ctrl+Shift+` ``), 지연 PTY 생성·접힘 시 백그라운드 프로세스 유지, 다중 터미널 탭(`+` 기본 셸, `+ ▾` 셸 프로필 드롭다운: `pwsh.exe`·`powershell.exe`·`cmd.exe`·Git Bash 자동 감지), 전역 설정 패널 기본 터미널 프로필(`defaultTerminalProfile`), 상단 수평 리사이저(드래그·방향키·더블클릭 초기화), 라이트/다크 테마 팔레트 동기화, 스마트 복사/붙여넣기(선택 시 `Ctrl+C` 복사·미선택 시 SIGINT, `Ctrl+V`·우클릭 붙여넣기), `Ctrl+클릭` 외부 `http`/`https` URL 및 워크스페이스 로컬 파일(`path:line`) 열기, 워크스페이스 전환·창 종료 시 PTY 자동 정리 지원 ([상세 스펙](.backlog/done/integrated-terminal/spec.md), [티켓 01](.backlog/done/integrated-terminal/issues/01-terminal-pty-backend-and-packaging.md), [티켓 02](.backlog/done/integrated-terminal/issues/02-terminal-panel-shell-and-multi-tabs.md), [티켓 03](.backlog/done/integrated-terminal/issues/03-shell-profile-dropdown-and-config.md), [티켓 04](.backlog/done/integrated-terminal/issues/04-terminal-smart-clipboard-and-links.md), [티켓 05](.backlog/done/integrated-terminal/issues/05-terminal-docs-context-and-verify.md))
- 전용 `wiki-editor` 앱 로고 및 아이콘 추가: Windows 패키징 아이콘(`build/icon.ico`), 런타임 창 아이콘(`build/icon.png`), 렌더러 파비콘(`icon.svg`) 적용

### Changed
- 메인 창과 보조 창의 상단 타이틀 바와 애플리케이션 메뉴 바를 32px 통합 타이틀 바(`titleBarStyle: 'hidden'` + `titleBarOverlay`)로 통합: 메인 창 좌측에 `File`, `Settings`, `Terminal`, `Help` 커스텀 드롭다운 메뉴(키보드 탐색 및 `menu:run-action` IPC 연동), 중앙에 앱 이름·버전(`Wiki Editor v{version}`, 보조 창은 `<문서명> - Wiki Editor v{version}`), 우측에 테마와 동기화된 네이티브 창 제어 버튼 배치

## [1.9.0] - 2026-11-24

### Added
- 액티비티 바 전용 `Compare` 뷰 및 브랜치·워크트리 간 코드 Diff 비교 기능 추가: 검색 가능한 `Base`/`Compare` Ref 피커(`Worktrees` 커밋된 `HEAD`·`Local Branches`·`Remote Branches`), `⇄` 스왑, `3-dot (PR 방식)`/`2-dot (직접 비교)` 모드 전환, 전체·파일별 `+N -M` 통계와 경로 압축 폴더 트리·파일명 필터를 제공하는 `Files` 서브 탭, 단일 파일 포커스 읽기 전용 `branch-compare` Diff 탭 및 헤더 이전/다음(`↑`/`↓`) 파일 순회 네비게이션, 비교 범위 내 커밋 목록·인라인 상세(해시 복사·본문·변경 파일)·커밋 Diff 탭을 연동한 `Commits` 서브 탭 지원 ([상세 스펙](.backlog/done/git-branch-compare/spec.md), [티켓 01](.backlog/done/git-branch-compare/issues/01-branch-compare-backend-and-ipc.md), [티켓 03](.backlog/done/git-branch-compare/issues/03-compare-view-shell-and-files-diff.md), [티켓 04](.backlog/done/git-branch-compare/issues/04-compare-commits-tab-and-inline-detail.md))
- Diff 탭의 보조 창(Auxiliary Window) 분리·드래그 이동 및 다중 창 Diff 뷰어 동기화 지원 ([티켓 05](.backlog/done/git-branch-compare/issues/05-compare-polish-docs-and-context.md))

### Changed
- `Changes` · `Stashes` · `Graph` · `Compare`가 공유하는 공통 `Diff 뷰어`를 고도화하여 좌우 비교(Side-by-Side)·인라인(Inline) 양쪽 모드 모두에서 수정된 줄 내 실제 변경 토큰을 강조하는 단어 단위(Intra-line) 하이라이트와 파일 확장자별 코드 구문 강조(Syntax Highlighting) 적용 ([티켓 02](.backlog/done/git-branch-compare/issues/02-diff-viewer-word-highlight-and-syntax.md))

## [1.8.0] - 2026-11-21

### Added
- 레포 내 단일 원본 사용자 매뉴얼(`docs/manual.md`) 및 앱 내장 매뉴얼 뷰어 추가: 상단 메뉴 `Help > 사용자 매뉴얼`에서 대형 모달로 열람할 수 있으며, 최상단 단축키 치트시트(Windows `Ctrl` 기준 + macOS `Cmd` 안내)와 기능별 사용 가이드, 좌측 클릭 가능 목차(`h2`/`h3`), 상단 키워드 검색(섹션 필터링·일치 수 표시·본문 하이라이트), `Esc` 닫기를 지원 (`README.md` 매뉴얼 링크 및 `GEMINI.md` 매뉴얼 갱신 규칙 포함)

## [1.7.1] - 2026-11-21

### Changed
- 코드베이스 5개 핵심 영역의 아키텍처 심화 리팩토링(기존 사용자 기능·UI 동작 100% 보존): ([상세 스펙](.backlog/done/architecture-deepening/spec.md))
  - 검색·프론트매터 스키마 상태 머신·`allowCustom` 필드값 수집을 좁은 스토리지 심 위의 단일 `@shared` 모듈로 통합하고 메인/테스트 하네스 이중 구현 제거 ([티켓 01](.backlog/done/architecture-deepening/issues/01-shared-workspace-query-and-schema-module.md))
  - Git 변경 트랜잭션·문서 버퍼 discard 브래킷·Diff 탭 캐시·확인 다이얼로그·Stash 다이얼로그·Git 패널 아코디언/보기 상태를 단일 `GitSession` 모듈로 응집하고 아코디언 분할 로직 공용화 ([티켓 02](.backlog/done/architecture-deepening/issues/02-deepen-git-session-and-panel-module.md))
  - 메인 창 시작 초기화·중복 창 포커스·미저장 확인·레이아웃 복원·`workspace-state.json` 영속화를 `MainWindowWorkspaceLifecycle` 모듈로 통합하고 폴더 트리 모듈을 순수 트리 책임으로 분리 ([티켓 03](.backlog/done/architecture-deepening/issues/03-collapse-main-window-workspace-lifecycle.md))
  - 메인·보조 창 멀티 윈도우 세션 라우팅·닫기 게이트·0탭 자동 닫기·드래그 격리 규칙을 창 호스트 심 위의 공유 `WindowSessionCoordinator`로 추출하고 미사용 `activateOrOpen` IPC 채널 및 단독 세션 폴백 분기 제거 ([티켓 04](.backlog/done/architecture-deepening/issues/04-shared-window-session-coordinator.md))
  - 탭 저장소 전이 이벤트 기반 `PaneNavigationCoordinator`로 검색 점프·목차 스크롤 무효화를 통합하고, `Split` 모드 목차 스크롤을 `Raw` 단일 드라이버로 통일하며 미사용 분할 리사이즈 코드 제거 ([티켓 05](.backlog/done/architecture-deepening/issues/05-unify-pane-navigation-and-split-scroll.md))

### Fixed
- 대소문자를 구분하지 않는 POSIX 파일시스템(macOS APFS 등)에서 파일·폴더 이름의 대소문자만 변경할 때 중복 이름 오류가 발생하던 문제 수정 및 테스트 임시 디렉토리 경로 정규화

## [1.7.0] - 2026-11-21

### Added
- 액티비티 바 전용 `검색` 뷰(`Ctrl+Shift+F`) 및 워크스페이스 전체 텍스트 검색 추가: 세션 격리 기반 파일명·경로 및 본문 통합 검색(미저장 열린 문서 버퍼 우선 반영, 시스템 폴더·이미지·바이너리·`2MB` 초과 파일 제외, `Aa`/`ab`/`.*` 매칭 옵션, `200ms` 디바운스·IME 보호·이전 스캔 취소), 파일별 접기/펼치기 통합 결과 및 현재 에디터 모드를 유지한 본문 위치 점프 지원 ([상세 스펙](.backlog/done/document-search/spec.md), [티켓 01](.backlog/done/document-search/issues/01-workspace-search-service-and-ipc.md), [티켓 02](.backlog/done/document-search/issues/02-activity-bar-search-view-and-results.md), [티켓 05](.backlog/done/document-search/issues/05-workspace-search-match-jump-and-glossary.md))
- `Raw` · `위지윅(WYSIWYG)` · `Preview` · `Split` 전 4개 에디터 모드와 메인·보조 창 공용 플로팅 문서 내 찾기 바(`Ctrl+F`, 에디터 헤더 찾기 버튼) 추가: 선택 텍스트 자동 채움, `Aa`/`ab`/`.*` 옵션, `n / m` 매치 카운트·`Enter`/`Shift+Enter`(`F3`/`Shift+F3`) 순환 탐색, 편집기 영역 단위 상태 유지 및 UI 크롬(코드 블록 헤더·Mermaid SVG) 강조 제외 지원 ([티켓 03](.backlog/done/document-search/issues/03-in-document-find-bar-raw-and-split.md), [티켓 04](.backlog/done/document-search/issues/04-in-document-find-wysiwyg-and-preview.md))
- Git 패널 수동 Stash 관리 기능 추가: `Changes` · `Stashes` · `Graph` 3단 아코디언(`Stashes` 0건 기본 접힘·생성 시 자동 펼침), `Changes` 헤더(`Changes만 Stash` · Staged 유지) 및 개별 파일 호버 원클릭 즉시 Stash, `+` 버튼 및 `...` 메뉴의 Stash 입력 다이얼로그(메시지·보관 범위·미추적 파일 포함 설정), `Pop`/`Apply` 복원(충돌 시 Stash 보존), `Drop`/`Clear All` 위험(`danger`) 확인 다이얼로그, Stash 인라인 변경 파일 목록(3번째 부모 미추적 `?` 파일 포함) 및 읽기 전용 `stash` Diff 탭 미리보기, 미저장 버퍼 보호 및 다중 창 버퍼·폴더 트리·Diff 탭 자동 동기화 지원 ([상세 스펙](.backlog/done/git-stash-management/spec.md), [티켓 01](.backlog/done/git-stash-management/issues/01-stashes-section-quick-stash-and-restore.md), [티켓 02](.backlog/done/git-stash-management/issues/02-stash-dialog-drop-clear-and-single-file-stash.md), [티켓 03](.backlog/done/git-stash-management/issues/03-stash-inline-files-diff-tab-and-glossary.md))
- 워크스페이스 단위 YAML 프론트매터 스키마(`.wiki-editor/frontmatter.json`) 및 작성·관리 기능 추가: 6종 타입(`text`, `number`, `boolean`, `date`, `select`, `multi-select` with `allowCustom`) 사전 정의 스키마·Jira형 기본 템플릿 생성, 미정의 키·주석·복잡 YAML·줄바꿈(CRLF/LF)을 보존하는 비파괴 YAML 엔진 및 비차단 소프트 유효성 경고, 스키마 관리 모달(필드·옵션 편집, 순서 변경, 배지 색상, Raw JSON 탭 열기 및 파일 감시 양방향 동기화), 메인·보조 창 우측 사이드바 `문서 속성` 실시간 양방향 편집기 지원 ([상세 스펙](.backlog/done/frontmatter-search-filter/spec.md), [티켓 01](.backlog/done/frontmatter-search-filter/issues/01-frontmatter-engine-and-schema-ipc.md), [티켓 03](.backlog/done/frontmatter-search-filter/issues/03-right-sidebar-properties-accordion.md), [티켓 04](.backlog/done/frontmatter-search-filter/issues/04-schema-management-modal-and-raw-json-sync.md))
- 검색 패널 통합 프론트매터 필터·정렬·요약 배지 기능 추가: 텍스트 검색창 하단 세션 비영속 `프론트매터 필터 바`(활성 필터 칩, `+ 필터 추가` 키보드 피커, 타입별 연산자 AND 결합, `allowCustom` 워크스페이스 실사용 값 제안, 속성 단독 및 텍스트·정규식 결합 검색, 미저장 문서 버퍼 우선 반영), 검색 결과 프론트매터 요약 배지 및 배지 클릭 즉시 필터 추가, 스키마 옵션 순서 우선·빈 값 후순위 정렬 지원 ([티켓 05](.backlog/done/frontmatter-search-filter/issues/05-frontmatter-search-filter-engine-and-ipc.md), [티켓 06](.backlog/done/frontmatter-search-filter/issues/06-search-panel-frontmatter-filter-ui-and-glossary.md))

### Changed
- 우측 사이드바를 상단 `문서 목차` · 하단 `문서 속성` 2단 아코디언 및 공용 수평 섹션 리사이저 구조로 개편하고, `Raw` · `위지윅` · `Preview` · `Split` 전 에디터 모드와 문서 목차·문서 내 찾기·검색 점프가 YAML 프론트매터를 비파괴 보존하고 1-기반 본문 줄 오프셋을 일관되게 유지하도록 통합 ([상세 스펙](.backlog/done/frontmatter-search-filter/spec.md), [티켓 02](.backlog/done/frontmatter-search-filter/issues/02-markdown-pipeline-frontmatter-integration.md), [티켓 03](.backlog/done/frontmatter-search-filter/issues/03-right-sidebar-properties-accordion.md))
- Git `Pull`/`Sync` 실행 시 미커밋 로컬 변경 사항으로 인한 차단 오류 안내에 Stash 임시 보관 힌트를 추가 ([티켓 01](.backlog/done/git-stash-management/issues/01-stashes-section-quick-stash-and-restore.md))
- 자동화 테스트 스위트를 Vitest 멀티 프로젝트(`node` 순수 단위 테스트 라우팅 + `vmThreads` 풀), `GitService` 임시 저장소 샌드박스 모듈화 및 5개 병렬 도메인 스위트, `<App />` 단일·다중 창 도메인별 분할 구조로 개편하여 회귀 검증 속도 최적화 ([상세 스펙](.backlog/done/test-suite-speedup/spec.md), [티켓 01](.backlog/done/test-suite-speedup/issues/01-vitest-runtime-and-node-unit-routing.md), [티켓 02](.backlog/done/test-suite-speedup/issues/02-git-service-test-sandbox-and-parallel-suites.md), [티켓 03](.backlog/done/test-suite-speedup/issues/03-split-app-shell-workspace-panes-git-suites.md), [티켓 04](.backlog/done/test-suite-speedup/issues/04-split-app-editor-mermaid-outline-links-suite.md), [티켓 05](.backlog/done/test-suite-speedup/issues/05-split-multi-window-integration-suites.md))

## [1.6.0] - 2026-11-20

### Added
- `git:fetch` 서비스·IPC 연동 및 Git 패널 스마트 커밋·트리 보기 기능 추가: 원격 참조 갱신(`Fetch`), 저장소 상태별 스마트 기본 CTA(`Commit` / `Commit & Push` / `Commit & Sync` 스플릿 드롭다운, 클린 상태 `Publish Branch` / `Sync Changes N↓ M↑` 자동 전환, `Staged = 0` 시 전체 자동 Stage 확인 다이얼로그), `Changes` 섹션 경로 압축 폴더 트리 보기(`a/b/c`) 및 파일 행 호버 `파일 열기` 액션 지원 ([상세 스펙](.backlog/done/git-panel-vscode-style/spec.md), [티켓 01](.backlog/done/git-panel-vscode-style/issues/01-git-fetch-and-header-branch-subrow.md), [티켓 02](.backlog/done/git-panel-vscode-style/issues/02-smart-commit-cta-and-auto-stage.md), [티켓 03](.backlog/done/git-panel-vscode-style/issues/03-changes-file-list-tree-view-and-hover-actions.md))

### Changed
- Git 패널을 단일 저장소 VS Code 스타일로 전면 개편: 기존 상단 고정 공통 영역을 제거하고 `"Source Control"` 헤더(`새로고침`, `...` 더 보기 메뉴) + 26px 브랜치 서브행(클릭 즉시 전환 브랜치 피커, `↓N ↑M` Sync / `☁ 미게시` Publish 트리거)으로 전환, 1줄 자동 확장 커밋 입력창·`Staged Changes` 0건 자동 숨김·22~24px 컴팩트 파일 행(VS Code 상태 문자·색상 및 삭제 취소선)·`lucide-react` 아이콘 통일, `Graph` 섹션 범위 전환(`Auto`/`현재 브랜치`) + `Fetch`·`Pull`·`Push`·`새로고침` 아이콘 툴바 및 우측 정렬 병합 Ref 배지(`◎ branch` + `☁`, 중복 `HEAD` 생략, 태그 배지)·인라인 커밋 상세 파일 행 스타일 통일 ([상세 스펙](.backlog/done/git-panel-vscode-style/spec.md), [티켓 01](.backlog/done/git-panel-vscode-style/issues/01-git-fetch-and-header-branch-subrow.md), [티켓 03](.backlog/done/git-panel-vscode-style/issues/03-changes-file-list-tree-view-and-hover-actions.md), [티켓 04](.backlog/done/git-panel-vscode-style/issues/04-graph-vscode-toolbar-ref-badges-and-domain-docs.md))
- 위지윅(WYSIWYG) 모드 마크다운 링크 UX 개선: 링크에 포인터 커서(`cursor: pointer`)를 표시하고 기존 `Ctrl`/`Cmd+클릭` 외 일반 클릭으로도 문서·섹션 링크 이동 지원(텍스트 드래그 선택 및 `Alt+클릭` 시 이동 방지)
- 위지윅(WYSIWYG) 플로팅 표 편집 툴바를 텍스트 버튼에서 그룹 구분선·즉시 표시 툴팁·삭제 위험 톤이 적용된 컴팩트 아이콘 버튼으로 개편(서식 툴바 및 표 셀 우클릭 컨텍스트 메뉴 텍스트 유지)

## [1.5.0] - 2026-11-19

### Added
- 앱 시작 및 워크스페이스 전환 시 워크스페이스별 이전 작업 상태를 별도 `workspace-state.json`에 원자적으로 영속화·복원: 폴더 트리 펼침 상태(`expandedDirs`), 메인 창 편집 공간 분할 레이아웃(`splitMode`, `splitRatio`, `activePaneId`), 열린 문서 탭 목록·순서·활성 탭 및 탭별 뷰 상태(`mode`, `cursor`, `scrollTop`, `splitPreviewRatio`) 자동 복원, 누락 파일·폴더 무오류 정리 및 동일 워크스페이스 재선택 시 초기화 방지 지원 ([상세 스펙](.backlog/done/workspace-state-persistence/spec.md), [티켓 01](.backlog/done/workspace-state-persistence/issues/01-workspace-state-storage-and-tree-restore.md), [티켓 02](.backlog/done/workspace-state-persistence/issues/02-pane-layout-and-tab-view-state-restore.md))
- 워크스페이스 뷰의 즐겨찾기·최근 워크스페이스 항목별 `새 창에서 열기`(`↗`) 버튼 및 다중 메인 창 워크스페이스 세션 아키텍처 추가: 메인 창별 독립 워크스페이스 파일시스템·파일 감시(`watch`)·공유 문서 버퍼 허브·Git·소속 보조 창 격리, 새 메인 창 초기 워크스페이스 지정 및 상태 복원, 이미 다른 메인 창에 열린 워크스페이스 선택 시 기존 창 자동 복원·포커스 전환 지원 ([상세 스펙](.backlog/done/open-workspace-new-window/spec.md), [티켓 01](.backlog/done/open-workspace-new-window/issues/01-multi-main-window-session-coordinator-and-ipc.md), [티켓 02](.backlog/done/open-workspace-new-window/issues/02-workspace-view-open-in-new-window-button.md), [티켓 03](.backlog/done/open-workspace-new-window/issues/03-cross-window-duplicate-workspace-focus-and-domain-docs.md))

### Changed
- Mermaid 다이어그램 블록 리사이즈 핸들 사용성 및 Contain 스케일링 개선: 가용 영역 비율 유지 자동 스케일링(Contain 피팅) 및 동적 높이 경계(`64px`~`1600px`), 카드 하단 전체 폭 히트존·실시간 높이 수치 배지 및 위지윅 단일 카드 테두리 통합, 배율·패닝·수동 높이를 한 번에 되돌리는 통합 `뷰 초기화` 버튼, 문서 스크롤 좌표 기반 드래그와 상·하단 가장자리 자동 스크롤(에디터 하단 여백 `120px`), 열린 탭 세션 메모리 기반 모드·탭 전환 간 블록별 수동 높이 유지 지원 ([상세 스펙](.backlog/done/mermaid-resize-handle/spec.md), [티켓 01](.backlog/done/mermaid-resize-handle/issues/01-contain-scaling-and-unified-card-handle.md), [티켓 02](.backlog/done/mermaid-resize-handle/issues/02-document-coords-and-edge-autoscroll.md), [티켓 03](.backlog/done/mermaid-resize-handle/issues/03-tab-session-height-persistence-and-glossary.md))

### Fixed
- 위지윅(WYSIWYG) 모드에서 외부 클립보드 텍스트(IDE·웹페이지 HTML 및 들여쓰기 포함 텍스트) 붙여넣기 시 강제로 코드 블록으로 변환되던 문제를 수정하여 평문(`text/plain`) 마크다운 기준으로 일관되게 붙여넣도록 개선
- Raw 모드 에디터에서 인라인 코드(`monospace`)의 불투명 배경색으로 인해 텍스트 선택 영역 하이라이트가 가려지던 문제 수정

## [1.4.0] - 2026-11-17

### Added
- Git 패널 `Changes` 섹션의 `변경 사항` 목록에 개별 파일 즉시 롤백(`↶`) 및 위험 강조(`danger`) 확인 다이얼로그 기반 전체 롤백(`전체 ↶`) 추가: 추적 수정·삭제(`M`, `D`) 파일의 Index 기준 복원(Staged 변경 보존), 병합 충돌(`U`) 파일의 현재 브랜치(`HEAD`) 강제 복원, 미추적(`?`) 파일의 OS 휴지통 이동, 롤백 대상 한정 미저장 확인 및 다중 창 문서 버퍼·`unstaged` Diff 탭 자동 동기화 지원 ([상세 스펙](.backlog/done/git-discard-changes/spec.md), [티켓 01](.backlog/done/git-discard-changes/issues/01-single-file-discard-and-tab-sync.md), [티켓 02](.backlog/done/git-discard-changes/issues/02-discard-all-and-danger-confirm-dialog.md))
- 탐색기 폴더 트리에서 `Ctrl`(`Cmd`)·`Shift`+클릭 다중 항목 선택, 일괄 상대·절대 경로 복사(줄바꿈 구분) 및 일괄 삭제, 드래그 앤 드롭을 통한 파일·폴더 위치 이동(폴더 500ms 호버 자동 펼침, 다중 이미지 에디터 본문 드래그 삽입, 열린 문서 버퍼·탭 경로 자동 갱신) 지원
- 위지윅(WYSIWYG)·Preview·Split 모드의 마크다운 코드 블록에 헤더 컨트롤 바(위지윅 인터랙티브 언어 선택 콤보박스 및 `mermaid` 블록 즉시 전환, Preview·Split 언어 배지, 원클릭 `코드 복사` 버튼) 및 다중 언어 Lezer 구문 강조(Syntax Highlighting) 추가
- Mermaid 다이어그램 블록에 배율 확대·축소(`25%`~`400%` 버튼, `Ctrl`/`Cmd`+마우스 휠 커서 기준 줌, 배율 초기화), 마우스 드래그 패닝(Pan), 하단 리사이즈 핸들 드래그·키보드·더블클릭 기반 뷰포트 높이 조절(`120px`~`1200px`) 지원

### Fixed
- 위지윅(WYSIWYG) 마크다운 에디터에서 브라우저 네이티브 맞춤법 검사(`spellcheck`) 밑줄이 표시되던 문제를 비활성화하여 수정

## [1.3.0] - 2026-11-16

### Added
- 문서 탭을 창 밖으로 드래그하거나 탭 컨텍스트 메뉴(`새 창으로 이동`)로 분리해 독립된 보조 창(Auxiliary Window)에서 편집하고, 다시 메인 창·다른 보조 창의 탭 바나 화면 분할 드롭 영역으로 드래그해 재결합·병합하는 다중 창 문서 편집 지원 ([상세 스펙](.backlog/done/detach-document-tab-window/spec.md), [티켓 02](.backlog/done/detach-document-tab-window/issues/02-auxiliary-window-shell-and-context-detach.md), [티켓 03](.backlog/done/detach-document-tab-window/issues/03-drag-out-to-auxiliary-window.md), [티켓 04](.backlog/done/detach-document-tab-window/issues/04-cross-window-tab-reattach-and-merge.md))
- 다중 창 간 실시간 공유 문서 버퍼 허브(타이핑 내용·미저장 배지·자동/수동 저장·파일 이름 변경/삭제 즉시 동기화) 및 탭 참조 카운트 기반 창 닫기(`X`)·워크스페이스 전환 미저장 확인 다이얼로그와 메인 창 종료 시 보조 창 종속 종료 지원 ([티켓 01](.backlog/done/detach-document-tab-window/issues/01-shared-document-buffer-hub.md), [티켓 05](.backlog/done/detach-document-tab-window/issues/05-window-lifecycle-and-unsaved-close-guard.md))
- 전용 로컬 에셋 프로토콜(`wiki-asset:`) 및 상대 경로 해석기를 통해 워크스페이스 로컬 이미지와 외부 웹 이미지를 Raw·위지윅·Preview·Split 전 에디터 모드에서 반응형으로 렌더링하고 마크다운 원문 상대 경로를 무손실 왕복 보존 ([상세 스펙](.backlog/done/markdown-image-insertion/spec.md), [티켓 01](.backlog/done/markdown-image-insertion/issues/01-local-image-protocol-and-rendering.md))
- Raw·위지윅 모드에서 클립보드 이미지 붙여넣기(`Ctrl+V`) 및 OS 파일 탐색기·폴더 트리 드래그 앤 드롭 이미지 삽입 지원(외부·클립보드 이미지는 현재 문서 하위 `assets/` 폴더에 자동 저장 및 중복 파일명 충돌 회피, 워크스페이스 내부 이미지는 복사 없이 상대 경로 연결) ([티켓 02](.backlog/done/markdown-image-insertion/issues/02-image-paste-and-drag-drop-ingestion.md))
- 폴더 트리에서 이미지 파일(`.png`, `.jpg`, `.gif`, `.webp`, `.svg`, `.bmp`, `.avif`) 클릭 시 텍스트 오염 없이 열리는 읽기 전용 이미지 미리보기 탭 추가 ([티켓 03](.backlog/done/markdown-image-insertion/issues/03-readonly-image-preview-tab.md))
- Mermaid 다이어그램 블록에 4종 원클릭 액션 바(`이미지 복사`, `코드 복사`, `PNG 저장`, `SVG 저장`) 추가: Preview·Split 플로팅 액션 바 및 위지윅 블록 헤더 통합, 활성 테마 배경색과 `16px` 여백을 포함한 `2x` 고해상도 PNG 클립보드 복사·파일 저장 및 단독 SVG 벡터 파일 내보내기 지원 ([상세 스펙](.backlog/done/mermaid-diagram-export/spec.md), [티켓 01](.backlog/done/mermaid-diagram-export/issues/01-mermaid-action-bar-and-code-copy.md), [티켓 02](.backlog/done/mermaid-diagram-export/issues/02-mermaid-png-clipboard-copy.md), [티켓 03](.backlog/done/mermaid-diagram-export/issues/03-mermaid-png-and-svg-file-export.md))

### Fixed
- 링크로 감싼 이미지(`[![alt](img.png)](...)`)가 포함된 마크다운 헤딩 파싱 시 중첩 대괄호로 인해 문서 목차(TOC) 제목 추출이 깨지던 문제 수정

## [1.2.0] - 2026-11-15

### Added
- 좌측 액티비티 바(`탐색기` · `Git` · `워크스페이스` 단일 뷰 전환, 재클릭 접기/펼치기, Git 변경 파일 수 배지), 즐겨찾기·최근 목록을 통합한 전용 `워크스페이스 뷰`, 좌·우 사이드바 경계 드래그/키보드 리사이저 추가 ([상세 스펙](.backlog/done/sidebar-redesign/spec.md), [티켓 02](.backlog/done/sidebar-redesign/issues/02-activity-bar-and-view-switching.md), [티켓 03](.backlog/done/sidebar-redesign/issues/03-workspace-view.md), [티켓 04](.backlog/done/sidebar-redesign/issues/04-left-sidebar-resize.md), [티켓 05](.backlog/done/sidebar-redesign/issues/05-right-sidebar-collapse-and-resize.md))
- 단일 탭 내 좌측 Raw 편집기와 우측 실시간 Preview를 나란히 표시하는 `Split` 에디터 모드(`Ctrl+4`, `Ctrl+Shift+M` 순환, 탭별 폭 비율 리사이저) 및 원본 줄 번호(`data-source-line`) 기반 양방향 선형 보간 스크롤·목차 동기화 ([상세 스펙](.backlog/done/mermaid-split-view-preview/spec.md), [티켓 01](.backlog/done/mermaid-split-view-preview/issues/01-split-editor-mode-and-resizable-pane.md), [티켓 03](.backlog/done/mermaid-split-view-preview/issues/03-line-synced-bidirectional-split-scroll.md))
- Mermaid 다이어그램 실시간 편집 중 문법 오류 발생 시 직전 정상 렌더링 SVG를 유지하고 인라인 문법 오류 배너만 표시하여 깜빡임 및 레이아웃 높이 흔들림 방지 ([티켓 02](.backlog/done/mermaid-split-view-preview/issues/02-mermaid-live-edit-last-valid-svg.md))
- Raw, 위지윅(WYSIWYG), Preview, Split 모든 에디터 모드에서 스크롤 위치에 따라 우측 문서 목차의 현재 헤딩을 실시간 강조(`aria-current="location"`)하고 가시 영역 이탈 시 자동 스크롤하는 Scroll Spy 지원 ([상세 스펙](.backlog/done/sidebar-scroll-and-outline-spy/spec.md), [티켓 02](.backlog/done/sidebar-scroll-and-outline-spy/issues/02-outline-active-heading-and-preview-spy.md), [티켓 03](.backlog/done/sidebar-scroll-and-outline-spy/issues/03-outline-spy-wysiwyg-raw-and-split-panes.md))
- Git 패널 `Changes` / `Graph` 상하 분할 아코디언(섹션 높이 리사이저 포함), 컬러 SVG 레인 기반 시각적 커밋 그래프(`전체`/`현재 브랜치` 범위 필터, 브랜치·태그 배지, `더 보기` 페이지네이션), 인라인 커밋 상세·변경 파일 목록 및 해시 복사 기능 ([상세 스펙](.backlog/done/git-graph-panel/spec.md), [티켓 01](.backlog/done/git-graph-panel/issues/01-git-panel-changes-graph-split.md), [티켓 02](.backlog/done/git-graph-panel/issues/02-commit-graph-and-branch-filter.md), [티켓 03](.backlog/done/git-graph-panel/issues/03-commit-inline-detail-and-files.md))
- Git `Changes`(Staged/Unstaged/Untracked) 및 `Graph` 커밋 변경 파일 클릭 시 열리는 읽기 전용 Diff 탭 뷰어(좌우 Side-by-Side / 인라인 Unified 비교 전환, `파일 열기` 연동, 활성 편집기 영역 탭 교체 재사용 및 Git 상태 변경 시 자동 동기화) ([티켓 04](.backlog/done/git-graph-panel/issues/04-read-only-diff-viewer-and-changes-integration.md), [티켓 05](.backlog/done/git-graph-panel/issues/05-graph-commit-file-diff-integration.md))
- Raw·위지윅 모드(본문 및 표 셀)에서 `[텍스트](`·`[](` 입력 및 `Ctrl+K` 단축키로 동작하는 링크 자동완성 메뉴(현재 문서 `#섹션` 및 워크스페이스 내 전체 마크다운 파일 상대 경로 검색·추천 정렬)와 Preview 일반 클릭 / Raw·위지윅 `Ctrl+클릭` 문서·섹션 이동 및 깨진 링크 오류 배너 안내 ([상세 스펙](.backlog/done/markdown-link-insertion/spec.md), [티켓 01](.backlog/done/markdown-link-insertion/issues/01-section-link-autocomplete-and-ctrl-k.md), [티켓 02](.backlog/done/markdown-link-insertion/issues/02-workspace-file-link-autocomplete.md), [티켓 03](.backlog/done/markdown-link-insertion/issues/03-markdown-link-navigation-and-missing-target-banner.md))
- 탐색기 폴더 트리 우클릭 컨텍스트 메뉴에 `상대 경로 복사` 및 `절대 경로 복사` 항목 추가

### Changed
- 문서 목차(Outline)를 독립된 우측 사이드바(접기/펼치기 및 너비 조절 지원)로 분리하고, 전역 설정 패널을 화면 중앙 모달 대화상자로 전환 ([티켓 01](.backlog/done/sidebar-redesign/issues/01-outline-to-right-sidebar.md), [티켓 06](.backlog/done/sidebar-redesign/issues/06-settings-modal.md))
- 탐색기 헤더에서 워크스페이스 전환기 팝오버를 제거해 간결화하고, Git 패널의 레거시 내부 접기 토글을 제거하여 상단 고정 공통 제어(브랜치 전환·`Pull`/`Push`/`Sync`) + 하단 분할 섹션 구조로 개편 ([티켓 03](.backlog/done/sidebar-redesign/issues/03-workspace-view.md), [티켓 01](.backlog/done/sidebar-scroll-and-outline-spy/issues/01-viewport-scroll-and-git-header.md), [티켓 01](.backlog/done/git-graph-panel/issues/01-git-panel-changes-graph-split.md))
- 애플리케이션 메뉴 바를 `File`, `Settings`(`설정 패널`, `테마 전환`), `Help` 3개 메뉴 구성으로 단순화
- 번들링 대상 패키지를 `devDependencies`로 이동하고 `electron-builder`의 `npmRebuild`를 비활성화하여 패키징 빌드 속도 및 결과물 구성 최적화

### Removed
- 사용자 정의 커스텀 슬래시 명령어(`/` 자동완성 팝업, 템플릿 엔진, 전역 설정 패널 관리 섹션 및 `config.json`의 `customCommands` 스키마 필드) 제거
- 본문 내 인라인 목차(`<!-- toc -->` / `/toc`) 자동 렌더링·삽입 및 본문 헤딩 번호 쓰기·제거·본문 내 자동 넘버링 표시 기능을 제거하고 우측 문서 목차 사이드바 전용(`목차 번호 표시` 토글 유지)으로 일원화

### Fixed
- 긴 마크다운 문서 스크롤 시 앱 전체 뷰포트가 함께 밀려 올라가 사이드바·탭 바·에디터 헤더·서식 툴바가 화면 밖으로 이탈하던 레이아웃 오버플로우 버그 수정 및 영역별 독립 스크롤 격리 ([티켓 01](.backlog/done/sidebar-scroll-and-outline-spy/issues/01-viewport-scroll-and-git-header.md))
- 이미지(`![alt](...)`)가 포함된 마크다운 헤딩 파싱 시 대체 텍스트(alt)가 문서 목차 제목에서 누락되던 문제 수정
- 워크스페이스 전환 중 백그라운드 마크다운 파일 목록 갱신이 겹칠 때 워크스페이스 전환이 중단되던 문제 수정

## [1.1.0] - 2026-11-15

### Added
- 구조화된 상시 JSONL 앱·에러 로깅(`LogService`, 2MB×3 파일 자동 로테이션, 문서·설정 원문 제외 마스킹) 및 Main 생명주기·IPC·Git·설정 복구 자동 수집 ([상세 스펙](.backlog/done/app-error-logging/spec.md), [티켓 01](.backlog/done/app-error-logging/issues/01-main-log-service-and-help-report.md))
- Preload `window.wikiApi.log` 브리지 기반 렌더러 미처리 예외·오류 배너·Git·Mermaid 오류 수집 및 주요 UI 동작(탭·에디터 모드·화면 분할·워크스페이스) Breadcrumb 로깅 ([티켓 02](.backlog/done/app-error-logging/issues/02-renderer-breadcrumbs-and-error-logging.md))
- 애플리케이션 메뉴 바 `Help` 메뉴 추가: AI 진단용 마크다운 리포트를 클립보드에 복사하는 `Copy Bug Report`, 로그 폴더를 여는 `Open Log Folder`, 앱·런타임 버전을 표시하는 `Version` 다이얼로그 ([티켓 01](.backlog/done/app-error-logging/issues/01-main-log-service-and-help-report.md))
- 문서 탭 드래그 기반 상하 분할(`vertical`) 드롭 영역 및 분할 상태에서의 좌우↔상하 방향 전환 드롭 지원 ([티켓 01](.backlog/done/redesign-app-header/issues/01-drag-split-horizontal-and-vertical.md))
- 앱 실행 시 마지막으로 열었던 최근 워크스페이스 자동 복원 (유효하지 않은 경로는 최근 목록에서 자동 정리)

### Changed
- 내부 앱 헤더(`<header class="app-header">`)를 제거하고 `File`(`폴더 열기...`), `Edit`, `View`(`테마 전환`), `Settings`(`설정 패널`), `Window`, `Help` 구성의 네이티브 애플리케이션 메뉴 바로 일원화하여 세로 편집 공간 확대 ([상세 스펙](.backlog/done/redesign-app-header/spec.md), [티켓 03](.backlog/done/redesign-app-header/issues/03-application-menu-bar-and-headerless-shell.md))
- 워크스페이스 전환기 드롭다운을 왼쪽 사이드바 폴더 트리 상단 헤더로 통합하여 미열림 초기 상태에서도 즐겨찾기·최근 워크스페이스 즉시 전환 지원 ([티켓 02](.backlog/done/redesign-app-header/issues/02-sidebar-workspace-switcher.md))
- 상단 화면 분할 모드 버튼 그룹을 제거하고 드래그 앤 드롭 및 탭 컨텍스트 메뉴 중심으로 화면 분할 UX 단순화 ([티켓 01](.backlog/done/redesign-app-header/issues/01-drag-split-horizontal-and-vertical.md))

## [1.0.0] - 2026-11-14

### Added
- Electron + React 19 + TypeScript 기반 데스크톱 위키 에디터 스캐폴딩, `config.json` 전역 설정 관리, `window.wikiApi` IPC 브릿지 및 라이트/다크 테마 ([상세 스펙](.backlog/done/wiki-editor-v1/spec.md))
- 워크스페이스 폴더 트리(지연 로딩), 파일/폴더 CRUD, 즐겨찾기, `Ctrl+S` 저장 및 자동 저장(Auto-save) 지원 ([티켓 02](.backlog/done/wiki-editor-v1/issues/02-workspace-folder-tree-and-favorites.md))
- 중앙 문서 버퍼 스토어 기반 멀티 탭 및 2분할 Split View 레이아웃 ([티켓 03](.backlog/done/wiki-editor-v1/issues/03-multi-tab-and-split-pane-layout.md))
- Raw(CodeMirror 6), WYSIWYG(TipTap), Preview 3모드 마크다운 에디터 및 표 행/열 편집 기능 ([티켓 04](.backlog/done/wiki-editor-v1/issues/04-three-mode-markdown-editor-and-table.md))
- Mermaid 다이어그램 인라인 렌더링, 사이드바 Outline 목차(TOC) 및 하이브리드 헤딩 자동 넘버링 ([티켓 05](.backlog/done/wiki-editor-v1/issues/05-mermaid-toc-and-auto-numbering.md))
- 사용자 정의 커스텀 슬래시 명령어 엔진, 에디터 자동완성 및 설정 UI ([티켓 06](.backlog/done/wiki-editor-v1/issues/06-custom-slash-commands.md))
- 워크스페이스 Git 연동 패널(변경 파일 상태, Stage/Unstage, Commit, Pull/Push/Sync, 브랜치 전환) ([티켓 07](.backlog/done/wiki-editor-v1/issues/07-git-workspace-integration.md))
- `electron-builder` 언팩 빌드 스크립트(`build:unpack`) 및 UI 용어 문서 추가

