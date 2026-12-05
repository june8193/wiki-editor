# Spec: Windows 설치파일(NSIS) 패키징 · GitHub 자동 배포 · 자동 업데이트

## Problem Statement (문제 정의)

현재 Wiki Editor는 `electron-builder`가 폴더 언팩(`dir`) 대상만 지원하도록 구성되어 있어, Windows 사용자에게 표준 설치파일(`Setup.exe`) 형태로 배포할 수 없습니다. 또한 릴리즈 시 GitHub Releases 빌드 및 업로드가 자동화되어 있지 않고, 이미 설치된 앱이 새 버전을 확인·설치하는 자동 업데이트 기능도 없어 사용자가 매번 수동으로 파일을 내려받아 교체해야 하는 불편함이 있습니다.

## Solution (해결 방안)

Windows용 `electron-builder` NSIS 설치 마법사 패키징, GitHub Actions 기반 태그 트리거 자동 빌드·즉시 공개(Published) 릴리즈 파이프라인, `release-wiki-editor` 스킬 태그 연동, 그리고 `electron-updater` 기반의 백그라운드 자동 업데이트 및 상단 슬림 배너 UI를 통합 구축합니다.

- **Windows NSIS 설치 마법사**: 사용자별 설치(`perMachine: false`)로 UAC 관리자 권한 없이 설치 경로 선택, 바탕화면·시작메뉴 바로가기 생성, Windows 제어판 설치/제거 및 자동 업데이트를 지원합니다.
- **GitHub 자동 빌드·공개 릴리즈**: `release-wiki-editor` 스킬이 `vX.Y.Z` 태그를 생성·푸시하면 GitHub Actions(`windows-latest`)가 타입체크·테스트·빌드·`CHANGELOG.md` 릴리즈 노트 추출 후 인스톨러(`.exe`), 차등 업데이트(`.blockmap`), 메타데이터(`latest.yml`)를 GitHub Releases에 즉시 공개 업로드합니다.
- **백그라운드 자동 업데이트 + 상단 슬림 배너**: 패키징된 앱 시작 시 백그라운드에서 새 버전을 확인·다운로드(전역 설정 토글로 비활성화 가능)하고, 완료되면 **메인 창** 타이틀 바 아래 상단 슬림 배너로 알립니다. `Help > 업데이트 확인...` 메뉴로 수동 확인도 가능하며, 재시작 설치 전 열려 있는 모든 창(**메인 창**·**보조 창**)의 미저장 **문서 버퍼**를 보호합니다.

## User Stories (사용자 스토리)

1. As a Windows 사용자, I want 설치 마법사(`.exe`)로 원하는 경로에 앱을 설치하고 바탕화면·시작메뉴 바로가기 및 제어판 제거를 사용할 수 있기를, so that 압축 해제나 수동 실행파일 관리 없이 일반 데스크톱 앱처럼 편리하게 사용할 수 있다.
2. As a 릴리즈 담당자, I want `release-wiki-editor` 승인 한 번으로 버전 범프·체인지로그 커밋·`vX.Y.Z` 태그 푸시가 완료되고 GitHub Actions가 자동으로 테스트·NSIS 빌드·`CHANGELOG.md` 노트 반영·GitHub Releases 공개 업로드를 수행하기를, so that 별도 로컬 빌드나 수동 업로드 실수 없이 일관된 배포를 진행할 수 있다.
3. As a 앱 사용자, I want 패키징된 앱 실행 시 백그라운드에서 자동으로 업데이트를 확인·다운로드하고 설치 준비가 끝났을 때만 **메인 창** 상단 슬림 배너로 안내받기를, so that 작업 흐름을 방해받지 않으면서 최신 버전을 유지할 수 있다.
4. As a 앱 사용자, I want **애플리케이션 메뉴 바**의 `Help > 업데이트 확인...` 메뉴로 즉시 업데이트를 확인하고 진행률·최신 버전 여부·오류(다시 시도)·미패키징 환경 안내를 상단 배너로 확인하기를, so that 원할 때 직접 업데이트 상태를 점검하고 조치할 수 있다.
5. As a 앱 사용자, I want 업데이트 배너의 `[지금 재시작하여 설치]`를 눌렀을 때 열려 있는 모든 **메인 창**·**보조 창**의 미저장 **문서 버퍼**가 먼저 보호되고, `[나중에]`를 선택하면 다음 앱 종료 시 자동으로 설치되기를, so that 편집 중인 문서가 유실되지 않고 안전하게 업데이트를 적용할 수 있다.
6. As a 앱 사용자, I want **전역 설정 패널**과 `config.json`에서 자동 업데이트 확인(`autoCheckUpdates`)을 켜거나 끌 수 있기를, so that 필요 시 자동 확인을 제어하고 열려 있는 모든 창에 즉시 반영할 수 있다.

## Implementation Decisions (구현 결정사항)

### 1. Windows NSIS 패키징 및 Publish 계약
- Windows 빌드 타깃을 `nsis`로 설정하고, 기존 로컬 언팩 확인용 `--dir` 빌드 스크립트는 유지하면서 인스톨러 빌드 전용 스크립트를 추가합니다.
- NSIS 옵션은 **설치 마법사**(`oneClick: false`), **사용자별 설치**(`perMachine: false`, 자동 업데이트 시 UAC 권한 상승 불필요), 설치 경로 변경 허용(`allowToChangeInstallationDirectory: true`), 바탕화면·시작메뉴 바로가기 생성(`createDesktopShortcut: true`, `createStartMenuShortcut: true`, `shortcutName: "Wiki Editor"`), 산출물 파일명 `wiki-editor-Setup-${version}.${ext}`로 구성합니다.
- 코드 서명은 **미서명 빌드**로 유지하며(`latest.yml` SHA-512 해시로 무결성 검증), GitHub Publish 공급자(`provider: "github"`, `owner: "june8193"`, `repo: "wiki-editor"`, `releaseType: "release"`)를 설정합니다.
- 런타임 패키징 의존성은 기존 `node-pty`와 자동 업데이트용 `electron-updater`로 엄격히 제한합니다.

### 2. GitHub Actions 배포 파이프라인 및 `release-wiki-editor` 연동
- `v*` 패턴의 Git 태그 푸시 시 `windows-latest` 환경에서 실행되는 릴리즈 워크플로우를 추가합니다(`permissions: contents: write`, 기본 `GITHUB_TOKEN` 사용).
- 워크플로우는 `npm ci` → `npm run typecheck` → `npm test` → `npm run build` 검증을 모두 통과한 뒤, `CHANGELOG.md`에서 태그 버전(`## [X.Y.Z]`)에 해당하는 섹션 본문을 추출하고, `electron-builder --win --publish always`로 인스톨러(`.exe`), `.blockmap`, `latest.yml`을 업로드해 즉시 공개(Published) 릴리즈를 생성·갱신합니다.
- `release-wiki-editor` 스킬의 6단계(Ship)는 `release: vX.Y.Z` 커밋 후 annotated tag `vX.Y.Z`를 생성하여 `origin master`와 함께 푸시(`git push origin master vX.Y.Z`)하고, GitHub Actions 워크플로우 실행 안내를 포함합니다.

### 3. 전역 설정 및 자동 업데이트 상태 머신
- `AppConfig`에 `autoCheckUpdates: boolean` (기본값 `true`)을 추가하여 정규화(`normalizeAppConfig`), 엄격 검증(`validateConfigPatch` / `validateConfigRaw`), **전역 설정 패널** 토글 UI 및 다중 창 설정 동기화를 지원합니다.
- *UI 프로토타입에서 확정된 상태 머신 타입*:
  ```ts
  type AppUpdateStatus =
    | { state: 'idle' }
    | { state: 'checking'; source: 'auto' | 'manual' }
    | { state: 'available'; version: string; source: 'auto' | 'manual' }
    | { state: 'downloading'; version: string; percent: number; source: 'auto' | 'manual' }
    | { state: 'downloaded'; version: string; source: 'auto' | 'manual' }
    | { state: 'up-to-date'; currentVersion: string; source: 'manual' }
    | { state: 'unsupported'; reason: 'not-packaged'; source: 'manual' }
    | { state: 'error'; message: string; source: 'auto' | 'manual' }
  ```
- **상태 전이 및 노출 불변식**:
  - **자동 확인 (`source: 'auto'`)**: 패키징된 앱(`app.isPackaged === true`)이고 `autoCheckUpdates === true`일 때 앱 시작 시 1회 실행합니다. `checking`·`available`·`downloading`·`up-to-date`·`error` 상태에서는 배너를 띄우지 않고 조용히 처리(`error`는 `warn` 로그 기록)하며, `downloaded` 상태에 도달했을 때만 배너를 표시합니다.
  - **수동 확인 (`source: 'manual'`)**: **애플리케이션 메뉴 바** `Help > 업데이트 확인...` 실행 시 트리거합니다. 미패키징 환경(`!app.isPackaged`)이면 `unsupported` 상태를 반환하며, 패키징 환경에서는 진행 중·다운로드 진행률(%)·최신 버전·준비됨·오류(`다시 시도`) 상태를 모두 배너에 반영합니다.
  - **중복 확인 가드**: 이미 `checking` 또는 `downloading` 상태일 때 추가 확인 요청이 들어오면 진행 상태를 유지해 중복 요청을 방지하고, 이미 `downloaded` 상태면 `downloaded` 상태를 재전달합니다.
  - **종료 시 자동 설치 & 미저장 보호**: `autoInstallOnAppQuit: true`를 활성화해 `[나중에]` 선택 시 다음 정상 종료 때 업데이트가 적용되도록 합니다. `[지금 재시작하여 설치]` 실행 시에는 열려 있는 모든 **메인 창**·**보조 창**의 미저장 **문서 버퍼** 닫기 보호 절차를 먼저 수행하며, 사용자가 한 창이라도 닫기를 취소하면 재시작·설치를 중단합니다.

### 4. 상단 슬림 배너 UI 및 문서 동기화
- 프로토타입에서 확정된 **방안 A(상단 슬림 배너)**를 채택하여 **메인 창** 타이틀 바 바로 아래(**오류 배너**와 동일한 최상단 띠 슬롯)에 표시함으로써 편집 영역을 가리지 않도록 합니다.
- `[나중에]` 또는 닫기(`✕`) 클릭 시 현재 세션의 배너를 숨길 수 있으며, 새로운 수동 확인 또는 상태 갱신 시 다시 표시됩니다.
- **애플리케이션 메뉴 바** `Help` 메뉴에 `업데이트 확인...` 항목을 추가합니다.
- 저장소 규칙에 따라 공식 어휘(`CONTEXT.md`)와 사용자 매뉴얼(`docs/manual.md`)을 함께 갱신합니다.

## Testing Decisions (테스트 결정사항)

- **검증 기준**: 내부 구현 세부사항이 아닌 공개 계약과 외부 관찰 동작(패키징 매니페스트, 릴리즈 노트 추출 결과, 설정 스키마 파싱/저장, 자동 업데이트 상태 전이 및 IPC 계약, 미저장 보호 닫기 연동, 배너/메뉴 DOM 렌더링)을 검증합니다.
- **사전 합의된 테스트 심 (Pre-agreed Seams)**:
  1. **패키징 매니페스트 · 릴리즈 노트 추출 · CI 워크플로우 검증 심**: Catches NSIS/Publish 설정 누락, 비허용 런타임 의존성 추가, `CHANGELOG.md` 버전 섹션 추출 오류, CI 트리거·검증 단계 누락 / Misses 실제 GitHub Actions 러너 환경 및 NSIS 바이너리 설치 동작.
  2. **`AppConfig` 검증/정규화 및 전역 설정 패널 심**: Catches `autoCheckUpdates` 기본값·엄격 검증·전역 설정 UI 토글 저장 및 다중 창 브로드캐스트 회귀 / Misses 실제 앱 재시작 후 `AutoUpdateService` 초기화 연동.
  3. **`AutoUpdateService`(주입된 `AppUpdater` 어댑터) + IPC 계약 + 미저장 보호 심**: Catches 자동/수동 확인 상태 전이, 미패키징 가드, 중복 확인 억제, `downloaded` 이벤트 브로드캐스트, 미저장 창 닫기 취소 시 설치 중단 / Misses 실제 `electron-updater` 네트워크 다운로드 및 NSIS 무음 설치 실행.
  4. **메인 창 업데이트 배너 · `TitleBar` `Help` 메뉴 렌더러 통합 심**: Catches 상태별(준비됨/다운로드 중/최신 버전/오류/미패키징) 배너 렌더링, 자동 vs 수동 노출 필터링, `[지금 재시작하여 설치]`/`[나중에]`/`[다시 시도]`/`Help > 업데이트 확인...` 사용자 인터랙션 / Misses 실제 Electron 프로세스 간 IPC 전송 지연.
- *(위 심 목록은 `/ticket-runner`의 사전 합의된 심(Pre-agreed Seams)으로 사용됩니다.)*
- **참고할 기존 테스트 패턴 (Prior art)**: 패키징 매니페스트 검증 테스트, 설정 스키마·서비스·패널 테스트, IPC 계약·핸들러 테스트, 메인 창 셸 및 타이틀 바 메뉴 컴포넌트 테스트 패턴.

## Out of Scope (범위 제외 사항)

- Windows 코드 서명 인증서 구매 및 CI 서명 파이프라인 연동 (미서명 빌드 유지)
- macOS / Linux 인스톨러 패키징 및 크로스 플랫폼 자동 업데이트
- Beta/Alpha 등 프리릴리즈(Pre-release) 업데이트 채널 분리
- 업데이트 적용 전 인앱 전체 릴리즈 노트 모달 뷰어
- 사용자 거절이 불가능한 강제 업데이트 모드

## Further Notes (기타 참고사항)

- **미서명 빌드 안내**: 코드 서명 인증서가 없으므로 최초 설치 시 Windows Defender SmartScreen 경고가 표시될 수 있으며, 사용자는 `추가 정보 → 실행`으로 설치를 진행합니다. 이후 자동 업데이트 무결성은 `electron-updater`가 `latest.yml`의 SHA-512 해시를 통해 검증합니다.
- **다중 창 세션**: 업데이트 상태는 열려 있는 모든 **메인 창**에 동기화되며, `[지금 재시작하여 설치]` 실행 시 모든 창 그룹의 미저장 **문서 버퍼**를 일괄 확인해 안전하게 종료 후 설치합니다.
