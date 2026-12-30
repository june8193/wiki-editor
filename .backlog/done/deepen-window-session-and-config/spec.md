# Spec: 메인 창·보조 창 세션 조립 및 전역 설정 스토어 심화

## Problem Statement (문제 정의)

1. **반쪽짜리 창 세션 조립과 셸 React 브리지**: **메인 창** 셸이 최근 가장 자주 수정되는 핫스팟임에도 `CompareSession`, `useEditorWorkspace`(35개 필드 통과 래퍼 및 인코딩 재열기 **확인 다이얼로그** 분산), `VirtualTabRuntime`, `PaneNavigationCoordinator`를 React 상태와 다수의 `useEffect` 브리지로 이어 붙이고 있습니다. 특히 `EditorWindowFrame`이 `useEffect`로 `PaneNavigationCoordinator.setRuntimeContext`를 순환 주입하고, 활성 변경 파일 조회가 4개 내부 상태 구조를 직접 참조해 로컬리티가 크게 떨어집니다.
2. **비대칭적인 보조 창 수명주기**: **보조 창**은 전용 세션 모듈 없이 `useEditorWorkspace`와 단일 호출자 훅 `useVirtualTabRuntime`을 따로 묶어 쓰고 탭을 수동 스캔해 워크스페이스 루트를 도출하며, 인코딩 재열기 확인과 손실 저장 확인이 서로 다른 모듈에 흩어져 있습니다.
3. **전역 설정 변경 보일러플레이트 팬아웃**: 공유 설정 스키마는 선언적이지만, 렌더러 설정 컨트롤러가 필드별 래퍼 10개를 개별 정의하고 **메인 창** 셸이 11개 심볼을 구조 분해해 14개 설정 값·콜백을 **전역 설정 패널**에 개별 전달하므로 설정 1개 추가마다 3개 파일을 반복 수정해야 합니다.

## Solution (해결 방안)

- 비-React `ConfigStore` 모듈을 도입해 단일 낙관적 패치 갱신·순서 보장·롤백·브로드캐스트 동기화와 즐겨찾기/최근 워크스페이스 도메인 동작을 캡슐화하고, **전역 설정 패널** 심을 설정 스냅샷 + 통합 갱신으로 축소합니다.
- **메인 창**과 **보조 창**이 공유하는 코어 창 세션 조립 모듈(`EditorWorkspaceStores` 통합 인코딩/손실 저장 확인 + `VirtualTabRuntime` + 직접 인프로세스 연결된 `PaneNavigationCoordinator`)을 구축하고, **보조 창** 전용 `AuxiliaryWindowSession`을 대칭 도입해 `setRuntimeContext` React `useEffect` 순환 주입을 제거합니다.
- `MainWindowSession`에 `CompareSession`·Compare Diff 탐색·활성 변경 파일 조회 및 외부 입력 동기화를 흡수하고, 단일 호출자 얕은 훅(`useCompareSession`, `useVirtualTabRuntime` 래퍼)을 삭제하며 `useEditorWorkspace` 통과 계층을 축소해 셸을 얇은 뷰 바인딩으로 정리합니다.

## User Stories (사용자 스토리)

1. As a 사용자, I want **전역 설정 패널**의 모든 설정 변경이 실패 시 안전하게 롤백되고 열려 있는 모든 **메인 창**·**보조 창**에 일관되게 반영되기를, so that 여러 창을 띄워도 설정 불일치가 생기지 않습니다.
2. As a 사용자, I want **보조 창**에서도 **메인 창**과 동일하게 **문서 버퍼** 인코딩 재열기·손실 저장 **확인 다이얼로그**, **Diff 탭**/**스냅샷 탭** 정의 이동, **레퍼런스 섹션**, **심볼 검색 팔레트**가 일관되게 동작하기를, so that 분리된 창에서도 편집·탐색 품질이 떨어지지 않습니다.
3. As a 사용자, I want **Compare 패널**·**Git 패널**에서 연 **Diff 탭**의 이전/다음 파일 순회와 **심볼 검색 팔레트**의 변경 파일 우선순위가 끊김 없이 동작하기를, so that 대규모 변경 사항을 빠르게 검토할 수 있습니다.
4. As a 개발자, I want 창 조립·교차 스토어 조율이 React 훅과 `useEffect` 밖 단일 세션 모듈에 모여 있기를, so that 셸 마운트 없이 교차 기능 동작을 직접 테스트하고 핫스팟을 안전하게 변경할 수 있습니다.

## Implementation Decisions (구현 결정사항)

### 1. 전역 설정 스토어(`ConfigStore`) 및 전역 설정 패널 심 축소
- 낙관적 갱신, 동시 변경 순서 보장, 실패 롤백, 외부 브로드캐스트 재조정을 담당하는 비-React 설정 스토어 모듈을 도입하고, React 셸은 `useSyncExternalStore`로 스냅샷만 구독합니다.
- 7개의 단일 필드 래퍼를 단일 낙관적 패치 갱신으로 통합하고, 즐겨찾기·최근 워크스페이스처럼 고유 도메인 규칙이 있는 동작만 명시적으로 유지합니다.
- **전역 설정 패널**은 개별 설정 값/콜백 14개 대신 설정 스냅샷과 통합 갱신 동작을 받도록 심을 좁힙니다.

### 2. 공유 코어 창 세션 조립 및 보조 창 세션 대칭화
- **메인 창**과 **보조 창**이 공유하는 코어 창 세션 조립 모듈이 `EditorWorkspaceStores`, `VirtualTabRuntime`, `PaneNavigationCoordinator`를 직접 인프로세스 연결해 소유합니다.
- 인코딩 재열기 **확인 다이얼로그**와 손실 저장 **확인 다이얼로그** 오케스트레이션을 코어 세션 계층 한곳으로 통합합니다.
- `EditorWindowFrame`에서 `VirtualTabRuntime`을 읽어 `useEffect`로 `PaneNavigationCoordinator.setRuntimeContext`에 다시 밀어 넣는 순환 주입 브리지를 제거합니다.
- `AuxiliaryWindowSession`을 도입해 분리 탭의 워크스페이스 루트 도출과 초기 컨텍스트 로딩을 캡슐화하고, **보조 창** 셸이 **메인 창**과 대칭적인 세션 인터페이스를 소비하게 만듭니다.

### 3. 메인 창 세션 통합 및 얕은 훅 제거
- `MainWindowSession`이 `CompareSession`, Compare Diff 탐색(순회·캐시), 활성 Diff 변경 파일 조회(Compare/Graph/Stash/Git 상태 통합 해석), 외부 입력 동기화(자동 Fetch 설정, 다이얼로그 열림 상태, 가시성/포커스 이벤트)를 내부 소유하도록 심화합니다.
- 단일 호출자 얕은 훅(`useCompareSession`, `useVirtualTabRuntime` 래퍼)을 삭제하고, `useEditorWorkspace`의 35개 필드 통과 객체를 제거해 얇은 구독·단축키 바인딩만 남깁니다.

## Testing Decisions (테스트 결정사항)

- **검증 기준**: React 브리지 훅 내부가 아니라 설정 스토어·세션 공개 인터페이스 및 멀티 창 통합 동작을 검증합니다.
- **사전 합의된 테스트 심(Pre-agreed Seams)**:
  - **전역 설정 스토어 및 창 세션 공개 인터페이스 심 (`ConfigStore`, `MainWindowSession`, `AuxiliaryWindowSession`)**: Catches 낙관적 설정 패치/동시 순서/롤백/브로드캐스트 동기화, **메인 창**/**보조 창** 수명주기, 통합 인코딩 확인, `CompareSession`·`VirtualTabRuntime`·`PaneNavigationCoordinator` 직접 연결 및 활성 변경 파일 우선순위 오류 / Misses React 마운트 타이밍 및 DOM 포커스·스크롤.
  - **렌더러 셸·멀티 창 통합 심 (인메모리 하네스)**: Catches 셸 뷰 바인딩 누락, **전역 설정 패널** 연동, **메인 창**↔**보조 창** 탭 분리/이동·가상 탭 복원 회귀 / Misses 실제 Electron 다중 창 OS 동작.
- *(위 심 목록은 `/ticket-runner`의 사전 합의된 심(Pre-agreed Seams)으로 사용됩니다.)*
- **테스트 전략 (Replace, don't layer)**: 삭제되는 얕은 훅(`useCompareSession`, `useVirtualTabRuntime`) 및 `setRuntimeContext` 수동 주입 테스트는 세션 공개 인터페이스 기반 테스트로 대체합니다.
- **참고할 기존 테스트 패턴(Prior art)**: 기존 `MainWindowSession`, `MainWindowWorkspaceLifecycle`, `PaneNavigationCoordinator`, `SettingsPanel`, 멀티 창 통합 테스트.

## Out of Scope (범위 제외 사항)

- `config.json` 스키마 또는 선언적 필드 스펙 구조 변경.
- IPC 계약 통합 및 인메모리 테스트 하네스 루프백 전환(별도 스펙 `deepen-ipc-contract-and-loopback-harness`).
- 모달/메뉴 UI 현대화 및 CSP 적용(별도 스펙 `modern-web-ui-and-csp`).

## Further Notes (기타 참고사항)

- `modern-web-ui-and-csp`와 `deepen-diff-runtime-and-viewer` 완료 후 진행하면 **전역 설정 패널**, `EditorWindowFrame`, `VirtualTabRuntime` 재수정이 최소화됩니다.
