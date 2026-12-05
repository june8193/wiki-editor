# 02 — 자동 업데이트 설정 · 메인 서비스 상태 머신 · IPC 및 미저장 보호

**Spec:** [spec.md](../spec.md)

**What to build:** `AppConfig`에 `autoCheckUpdates`(기본값 `true`) 스키마·검증·**전역 설정 패널** 토글을 추가하고, `electron-updater`를 감싼 메인 프로세스 자동 업데이트 서비스와 Typed IPC 계약을 구현하여 패키징된 앱 시작 시 백그라운드 자동 확인·다운로드, 수동 확인 트리거, 미패키징 환경 가드, `autoInstallOnAppQuit`, 그리고 열려 있는 모든 **메인 창**·**보조 창**의 미저장 **문서 버퍼**를 보호한 뒤 재시작 설치하는 엔드투엔드 백엔드 경로를 완성합니다.

**Blocked by:** 01-nsis-installer-packaging-and-ci-release

**Status:** ready-for-agent

- [ ] `AppConfig`에 `autoCheckUpdates: boolean`(기본값 `true`)이 추가되어 `normalizeAppConfig` 및 `validateConfigPatch`/`validateConfigRaw` 엄격 검증이 동작하고, **전역 설정 패널** 토글 변경 시 `config.json` 저장 및 다중 **메인 창** 동기화가 이루어진다.
- [ ] 메인 프로세스 자동 업데이트 서비스가 프로토타입에서 확정된 `AppUpdateStatus` 상태 머신(`idle`, `checking`, `available`, `downloading`, `downloaded`, `up-to-date`, `unsupported`, `error`)을 관리하며, 패키징된 앱(`app.isPackaged === true`)에서 `autoCheckUpdates === true`일 때만 앱 시작 시 자동 확인을 1회 실행하고 `autoInstallOnAppQuit: true`를 설정한다.
- [ ] 미패키징 환경에서 수동 업데이트 확인 시 외부 네트워크 호출 없이 `unsupported`(`not-packaged`) 상태를 반환하고, 이미 `checking`/`downloading` 또는 `downloaded` 상태일 때 중복 확인 요청을 안전하게 가드한다.
- [ ] Typed IPC 계약 및 프리로드 API(`checkForUpdates`, `getStatus`, `quitAndInstall`, 상태 변경 이벤트 구독)와 `Help > 업데이트 확인...` 메뉴 액션이 등록되고, 상태 변경이 열려 있는 모든 **메인 창**에 브로드캐스트된다.
- [ ] `quitAndInstall` 요청 시 열려 있는 모든 **메인 창**·**보조 창**의 미저장 **문서 버퍼** 닫기 보호 절차를 먼저 실행해 사용자가 취소하면 설치를 중단하고, 모든 창 닫기가 허용된 경우에만 재시작 설치를 수행한다.
- [ ] 설정 검증/패널 테스트 및 주입된 `AppUpdater` 어댑터·IPC·미저장 보호 단위/통합 테스트가 모두 통과한다.
