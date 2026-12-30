# Spec: 단일 IPC 계약 통합 및 인메모리 루프백 하네스 심화

## Problem Statement (문제 정의)

1. **이중 선언된 IPC 계약과 레거시 optional 누수**: 14개 IPC 네임스페이스의 채널 상수·인터페이스가 두 공유 모듈에 이중으로 선언되어 드리프트 방지를 위한 어댑터가 따로 필요하며, 과거 일부 단위 테스트 스텁 편의 때문에 `WikiApi`의 다수 네임스페이스·메서드가 optional로 남아 프로덕션 렌더러 호출부 전반에 불필요한 `?.` 분기가 누수됩니다.
2. **메인 IPC 등록/해제 보일러플레이트**: 메인 엔트리포인트가 14개 개별 `register*Ipc` 호출과 14개 수동 `dispose*Ipc` 변수를 직접 나열해 관리합니다.
3. **실제 IPC 심을 우회하는 인메모리 테스트 하네스**: 1,700줄이 넘는 `inMemoryWikiHarness`가 `createWikiApi`·`createIpcDispatcher`·`register*Ipc` 심을 우회해 버퍼·창·프론트매터·Git 등 메인 라우팅과 기본값을 손으로 재구현합니다. 엔드포인트 추가마다 4곳 이상을 동시에 수정해야 하고, `requireMainSession`·`assertActiveWorkspaceRoot` 같은 메인 IPC 보안 가드는 렌더러 통합 테스트에서 검증되지 않습니다.

## Solution (해결 방안)

광범위 리팩토링 리스크를 통제하기 위해 확장-축소 2단계로 전환합니다.
1. **단일 IPC 계약 + 메인 IPC 레지스트리**: 선언적 IPC 계약(`WIKI_IPC_CONTRACT`)을 단일 선언 소스로 삼아 채널 맵과 모든 `Wiki*Api`/`WikiApi` 타입을 파생시켜 이중 선언과 불필요한 optional 누수를 제거하고(단위 테스트 부분 스텁 전용 헬퍼 타입 별도 제공), 14개 메인 IPC 핸들러 등록·해제를 하나의 메인 IPC 레지스트리 모듈로 통합합니다.
2. **인메모리 IPC 루프백 어댑터 전환**: Electron IPC 심에 인메모리 `IpcMain`/`IpcRenderer` 루프백 어댑터를 도입해 렌더러 통합 테스트 하네스가 실제 `createWikiApi` → 루프백 어댑터 → 메인 IPC 레지스트리 → `register*Ipc` 핸들러 → 인메모리 백킹 어댑터를 통과하도록 마이그레이션하고, 중복된 수동 라우팅 코드를 제거합니다.

## User Stories (사용자 스토리)

1. As a 개발자, I want IPC 엔드포인트를 추가·변경할 때 선언적 계약 1곳과 메인 핸들러 1곳만 수정하면 프리로드·메인·테스트 하네스가 자동으로 일치하기를, so that 계약 드리프트와 반복 수정 비용을 제거할 수 있습니다.
2. As a 개발자, I want 렌더러 통합 테스트가 실제 `createWikiApi`와 `register*Ipc`의 세션·경로 보안 가드를 그대로 통과하기를, so that 하네스에서는 통과했지만 실제 Electron에서 깨지는 어긋남을 방지할 수 있습니다.
3. As a 개발자, I want 렌더러 코드에서 항상 존재하는 IPC 네임스페이스·메서드에 대한 불필요한 `?.` 방어 분기를 제거하고 싶기를, so that 타입 계약이 실제 런타임 불변식을 정직하게 반영합니다.

## Implementation Decisions (구현 결정사항)

### 1. 단일 선언 IPC 계약 및 테스트 부분 스텁 헬퍼
- `WIKI_IPC_CONTRACT`를 단일 선언 소스로 승격하고 채널 맵과 `Wiki*Api`/`WikiApi` 타입을 모두 이 계약에서 파생시킵니다.
- 실제로 항상 제공되는 네임스페이스·메서드의 레거시 optional 표시를 제거하고, 의도적으로 일부 메서드만 대체하는 단위 테스트를 위해 별도의 부분 스텁 헬퍼 타입을 제공합니다.
- 프로덕션 렌더러 호출부에서 항상 존재하는 네임스페이스/메서드에 붙은 불필요한 `?.` 분기를 제거합니다.

### 2. 단일 메인 IPC 레지스트리 모듈
- 14개 `register*Ipc` 등록과 해제(`dispose`) 생명주기를 하나의 메인 IPC 레지스트리 모듈로 캡슐화합니다.
- 메인 엔트리포인트와 인메모리 루프백 테스트 하네스가 모두 동일한 레지스트리 모듈을 호출해 등록/해제 누수를 원천 차단합니다.

### 3. 인메모리 IPC 루프백 어댑터 및 하네스 전환
- Electron의 `ipcMain`/`ipcRenderer` 포트 뒤에 인메모리 루프백 어댑터를 구현합니다.
- `inMemoryWikiHarness`는 수동 라우팅 테이블 대신 실제 `createWikiApi` → 루프백 어댑터 → 메인 IPC 레지스트리(`register*Ipc`) → 인메모리 백킹 어댑터(`SharedDocumentBufferHub`, `WindowSessionCoordinator`, 가상 FS, Git 스텁 등) 구조로 동작합니다.
- 전환이 완료되면 중복된 버퍼·창·프론트매터·Git 등의 수동 IPC 라우팅 중복 코드를 제거합니다.

## Testing Decisions (테스트 결정사항)

- **검증 기준**: 내부 채널 등록 구현 세부가 아니라 계약 일치성, 보안 가드 차단, 전체 렌더러 통합 흐름의 외부 관찰 동작을 검증합니다.
- **사전 합의된 테스트 심(Pre-agreed Seams)**:
  - **단일 IPC 계약·메인 레지스트리·인메모리 루프백 통합 심 (`WIKI_IPC_CONTRACT` + `createWikiApi` + 메인 IPC 레지스트리 + 인메모리 루프백 어댑터)**: Catches 프리로드–메인 채널/타입 드리프트, 핸들러 등록/해제 누수, `requireMainSession`·`assertActiveWorkspaceRoot` 등 메인 IPC 보안 가드 우회, 전체 렌더러 E2E 통합 흐름(멀티 창·버퍼 동기화·Git·Compare·프론트매터·심볼 탐색·터미널·업데이트) 회귀 / Misses 실제 Electron structured-clone 직렬화 경계 및 OS 네이티브 파일/PTY 동작.
- *(위 심 목록은 `/ticket-runner`의 사전 합의된 심(Pre-agreed Seams)으로 사용됩니다.)*
- **참고할 기존 테스트 패턴(Prior art)**: 기존 프리로드 계약 브리지 테스트, `ipcDispatcher` 및 각 `register*Ipc` 테스트, `inMemoryWikiHarness` 계약/코어/프론트매터 및 전체 렌더러 통합 테스트 스위트.

## Out of Scope (범위 제외 사항)

- 새로운 IPC 채널·기능 추가 또는 기존 IPC 페이로드 의미 변경.
- Electron preload `contextIsolation`/`sandbox` 보안 아키텍처 변경.
- 실제 Electron 프로세스를 띄우는 Playwright 등 외부 E2E 테스트 인프라 도입.

## Further Notes (기타 참고사항)

- 앞선 3개 스펙(`modern-web-ui-and-csp`, `deepen-diff-runtime-and-viewer`, `deepen-window-session-and-config`)이 완료되어 렌더러 구조가 안정화된 뒤 마지막에 진행하는 것을 권장합니다.
- 광범위 변경이므로 01(계약 단일화 + 메인 레지스트리)과 02(인메모리 루프백 전환)를 분리해 각 티켓 단위로 전체 타입체크와 테스트 스위트를 통과시킵니다.
