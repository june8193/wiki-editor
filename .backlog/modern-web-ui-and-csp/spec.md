# Spec: 모던 웹 UI·접근성 현대화 및 렌더러 CSP

## Problem Statement (문제 정의)

1. **런타임 기준 미명시 및 보안 안전망 공백**: `wiki-editor`는 Electron 45 단일 Chromium 런타임 전용 데스크톱 앱이지만 브라우저 지원 정책이 문서화되어 있지 않아 최신 웹 표준 적용 시 불필요한 폴백·폴리필 고민이 반복됩니다. 또한 프로토콜 및 `webPreferences` 수준의 격리는 갖추고 있으나 렌더러 문서 전체를 감싸는 Content-Security-Policy(CSP)가 없어 XSS 방어 심층화가 비어 있습니다.
2. **수동 오버레이·메뉴 구현으로 인한 접근성과 유지보수 마찰**: 7개 모달(**확인 다이얼로그**, **전역 설정 패널**, **스키마 관리 모달**, **심볼 검색 팔레트**, Stash 입력 다이얼로그, 매뉴얼 모달)과 10개 이상의 컨텍스트 메뉴·팝오버가 수동 `z-index` 계층, 외부 클릭 해제, 좌표 클램핑에 의존하고 있습니다. 이로 인해 배경 비활성화(`inert`)·포커스 트랩·호출자 포커스 복귀 누락, 위험(`danger`) **확인 다이얼로그**의 확인 버튼 `autoFocus` 실수 실행 위험, **애플리케이션 메뉴 바**의 단일 `Tab` 스톱 위반이 발생합니다.
3. **폼·모션·테마 표준 미적용**: **Git 패널** 커밋 입력이 명령형 `scrollHeight` 재계산으로 높이를 조절하고, **업데이트 배너**에 `prefers-reduced-motion` 대응과 시맨틱 `<progress>` 요소가 없으며, 테마 토큰이 라이트/다크 블록에 중복 선언되고 `color-scheme` 메타·`accent-color`·`scrollbar-color`가 빠져 있습니다.

## Solution (해결 방안)

Electron 45 단일 런타임 전용 정책을 `GEMINI.md`에 명문화하고, 불필요한 범용 웹 폴백·폴리필 없이 모던 웹 표준 기반으로 보안·UI·접근성 구조를 정리합니다.
- 프로덕션 렌더러에 실용적 엄격 CSP를 적용하고 개발 환경(Vite HMR)과 분리합니다.
- **Git 패널** 커밋 입력을 `field-sizing: content`로, **업데이트 배너**를 `prefers-reduced-motion` 대응과 네이티브 `<progress>`로 전환하며, `color-scheme` 메타·`light-dark()` 토큰 통합·`accent-color`·`scrollbar-color`를 적용합니다.
- 모든 모달·**확인 다이얼로그**·**심볼 검색 팔레트**를 네이티브 `<dialog>` + `showModal()` Top Layer로 통합하고, 위험(`danger`) **확인 다이얼로그**는 `취소`에 `autoFocus`를 배치합니다.
- **애플리케이션 메뉴 바**에 Roving Tabindex와 네이티브 Popover 드롭다운을 도입하고, 컨텍스트 메뉴·팝오버를 Popover API + CSS Anchor Positioning으로 전환해 수동 `z-index`·좌표 클램핑을 걷어냅니다.

## User Stories (사용자 스토리)

1. As a 사용자, I want 앱이 프로덕션 환경에서 허락된 로컬 코드·리소스 외의 외부·인라인 스크립트 실행을 차단하기를, so that 외부 마크다운이나 SVG 유입 시에도 2차 보안 안전망으로 보호받을 수 있습니다.
2. As a 사용자, I want **Git 패널** 커밋 입력창이 글자 수에 맞춰 자연스럽게 늘어나고 줄어들기를, so that 명령형 높이 계산 흔들림 없이 커밋 메시지를 쾌적하게 작성할 수 있습니다.
3. As a 사용자, I want OS의 움직임 줄이기 설정을 켰을 때 **업데이트 배너** 회전 애니메이션이 멈추거나 완화되고 다운로드 진행률이 표준 진행률 요소로 전달되기를, so that 시각 피로 없이 업데이트 상태를 확인할 수 있습니다.
4. As a 사용자, I want 앱 초기 로드 시 테마가 일관되게 적용되고 체크박스·스크롤바 등 브라우저 UI가 라이트/다크 테마와 자연스럽게 어울리기를, so that 눈부심과 시각 불일치가 줄어듭니다.
5. As a 사용자, I want 모든 모달과 **확인 다이얼로그**가 열려 있는 동안 배경이 비활성화되고 포커스가 다이얼로그 안에 머물며 닫힐 때 원래 위치로 돌아오기를, so that 키보드만으로 안전하고 일관되게 대화상자를 다룰 수 있습니다.
6. As a 사용자, I want 파일·폴더 삭제나 Git 전체 롤백 같은 위험(`danger`) **확인 다이얼로그**에서 기본 포커스가 `취소` 버튼에 위치하기를, so that 무심코 누른 `Enter`로 데이터가 손실되는 사고를 예방할 수 있습니다.
7. As a 사용자, I want **애플리케이션 메뉴 바**가 단일 `Tab` 스톱으로 동작하고 방향키·`Home`/`End`·`Esc`로 매끄럽게 탐색되기를, so that 데스크톱 앱과 동일한 키보드 메뉴 경험을 누릴 수 있습니다.
8. As a 사용자, I want **탭 바**·**폴더 트리**·Git/Compare·심볼·프론트매터 메뉴와 팝오버가 화면 가장자리에서 잘리지 않고 자동으로 안쪽으로 펼쳐지기를, so that 창 크기나 클릭 위치에 상관없이 모든 메뉴 항목을 사용할 수 있습니다.
9. As a 개발자, I want `GEMINI.md`에 Electron 45 단일 런타임 정책이 명시되어 있기를, so that 향후 UI 기능 구현 시 불필요한 구버전 브라우저 폴백·폴리필을 반복 검토하지 않아도 됩니다.

## Implementation Decisions (구현 결정사항)

### 1. 브라우저 지원 정책 및 테스트 환경
- `GEMINI.md`에 Electron 45 단일 Chromium 런타임 타깃 정책을 명문화하고, 범용 웹 브라우저(Safari/Firefox/구버전)용 폴백·폴리필은 추가하지 않습니다.
- 자동 테스트 환경(`jsdom`)은 네이티브 `showModal()`/`close()` 및 Popover 메서드를 기본 제공하지 않으므로 테스트 셋업 모듈에 최소한의 경량 테스트 스텁만 추가합니다. 앱 프로덕션 모듈에는 브라우저 분기 코드를 두지 않습니다.

### 2. 프로덕션 렌더러 실용적 엄격 CSP
- 프로덕션 렌더러에 `default-src 'self'`, `script-src 'self'`, `style-src 'self' 'unsafe-inline'`, `img-src 'self' wiki-asset: data: blob:`, `font-src 'self' data:`, `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'` 정책을 적용합니다.
- 개발 환경은 Vite HMR 인라인 스크립트·웹소켓 동작을 방해하지 않도록 프로덕션과 명확히 분리합니다.
- CodeMirror, TipTap, Mermaid, xterm.js의 런타임 인라인 스타일 주입을 고려해 `style-src 'unsafe-inline'`을 유지하며, `Trusted Types` 강제는 범위에서 제외합니다.

### 3. CSS·폼·모션 현대화
- **Git 패널** 커밋 입력 `<textarea>`는 선언적 `field-sizing: content`(고정 폭 `100%`, `height: auto`, 최소·최대 블록 크기 제한)로 전환하고 명령형 `scrollHeight` 재계산 효과를 제거합니다.
- **업데이트 배너** 회전 스피너는 `@media (prefers-reduced-motion: no-preference)` 내부로 제한(또는 `reduce` 시 감속)하고, 다운로드 진행률은 네이티브 `<progress max={100}>` 요소로 교체합니다.
- HTML 문서 헤더에 `<meta name="color-scheme" content="light dark">`를 선언하고, 라이트/다크 블록에 중복 선언된 색상 커스텀 프로퍼티를 `light-dark()` 단일 블록으로 통합하며 `:root`에 `accent-color`와 3:1 이상 대비의 `scrollbar-color`·`scrollbar-width`를 적용합니다.

### 4. 네이티브 `<dialog>` 모달 통합 및 포커스 정책
- **확인 다이얼로그**, **전역 설정 패널**, **스키마 관리 모달**, **심볼 검색 팔레트**, Stash 입력 다이얼로그, 매뉴얼 모달을 네이티브 `<dialog>` + `showModal()` 기반 공통 모달 모듈로 통합합니다.
- Top Layer 승격으로 기존 수동 `z-index` 적층과 중복 `role="dialog"`/`aria-modal`·수동 `Escape` 윈도우 리스너를 제거합니다.
- 닫기 정책은 `closedby`(`any`/`closerequest`/`none`)로 명시하고, `dialog:modal`과 `dialog::backdrop`에 `overscroll-behavior: contain`을 적용합니다.
- **확인 다이얼로그**의 기본 포커스(`autoFocus`)는 위험(`danger`) 톤일 때만 `취소` 버튼으로 이동하고, 일반(`primary`) 톤은 기존처럼 확인 버튼을 유지합니다.

### 5. 애플리케이션 메뉴 바 및 Popover·Anchor 메뉴 전환
- **애플리케이션 메뉴 바** 최상위 트리거에 Roving Tabindex(`0`/`-1`)를 적용해 단일 `Tab` 스톱으로 만들고, 닫힌/열린 상태에서 `ArrowLeft`/`ArrowRight`·`Home`/`End`·`Esc` 및 `Tab` 이탈 닫기를 지원합니다. 드롭다운은 네이티브 Popover(`popover="auto"`, `showPopover({ source })`)로 전환하고 열린 메뉴 간 전환 시 트랜지션을 즉시 처리합니다.
- **탭 바**, **폴더 트리**, Git/Compare 트리, 심볼 컨텍스트/후보, 프론트매터 필터 팝오버, 인코딩 메뉴, 터미널 프로필 메뉴 등 오버레이 메뉴·팝오버를 Popover API + CSS Anchor Positioning(`position-area`, `position-try` 반전)으로 전환합니다. 우클릭 메뉴는 커서 위치 0×0 고정 앵커를 통해 뷰포트 경계 오버플로우를 선언적으로 자동 반전시켜 수동 `z-index`와 좌표 클램핑 코드를 제거합니다.

### 6. 문서 동기화
- 키보드 포커스·메뉴 탐색 등 사용자에게 보이는 동작이 변경되는 티켓은 `docs/manual.md`를 함께 갱신합니다.

## Testing Decisions (테스트 결정사항)

- **검증 기준**: 내부 CSS/DOM 세부 구현이 아니라 CSP 정책 구성, 다이얼로그 열기/닫기/포커스, 메뉴 키보드 탐색, 진행률/입력창 동작 등 외부 관찰 가능한 동작을 검증합니다.
- **사전 합의된 테스트 심(Pre-agreed Seams)**:
  - **Electron 윈도우·CSP 구성 심 (`BrowserWindow` 옵션·세션 응답 헤더 훅 인터페이스)**: Catches 프로덕션/dev CSP 분기 누락·정책 위반·`webPreferences` 회귀 / Misses 실제 Chromium 런타임에서의 서드파티(Mermaid/CodeMirror/xterm) CSP 차단 여부.
  - **렌더러 모달·메뉴·오버레이 UI 상호작용 심 (Testing Library + 경량 `dialog`/`popover` 테스트 스텁)**: Catches `<dialog>` 열기/닫기/`closedby`·위험(`danger`) `취소` `autoFocus`·일반(`primary`) 유지·**애플리케이션 메뉴 바** 단일 `Tab` 스톱/방향키·팝오버 열림/닫힘/액션·`<progress>`/`field-sizing` 회귀 / Misses 실제 Chromium Top Layer 페인팅·CSS Anchor Positioning 자동 반전·`light-dark()`/`prefers-reduced-motion`/`scrollbar-color` 시각 렌더링.
- *(위 심 목록은 `/ticket-runner`의 사전 합의된 심(Pre-agreed Seams)으로 사용됩니다.)*
- **참고할 기존 테스트 패턴(Prior art)**: 기존 윈도우 보안 옵션 테스트, **확인 다이얼로그**·**업데이트 배너**·**애플리케이션 메뉴 바**·**Git 패널**·컨텍스트 메뉴 Testing Library 테스트.

## Out of Scope (범위 제외 사항)

- 대용량 마크다운 미리보기 및 **렌더링 비교**의 `content-visibility: auto` 적용.
- `Ctrl+F` 검색 강조의 CSS Custom Highlight API (`::highlight()`) 전환.
- `Trusted Types` CSP 강제 적용.
- 범용 웹 브라우저(Safari/Firefox/구버전)용 폴백 및 폴리필.
- `tsconfig` 컴파일 타깃 `ES2023+` 상향 및 `.toSorted()` 일괄 마이그레이션.

## Further Notes (기타 참고사항)

- `deepen-diff-runtime-and-viewer` 스펙과 변경 영역이 겹치지 않아 독립 진행이 가능하며, `deepen-window-session-and-config` 이전에 완료하면 **전역 설정 패널**·셸 재수정이 최소화됩니다.
- Electron 앱 패키징/개발 모드 기동 시 Mermaid·CodeMirror·TipTap·xterm.js가 CSP에 의해 차단되지 않는지 콘솔 오류 없이 확인하는 것을 권장합니다.
