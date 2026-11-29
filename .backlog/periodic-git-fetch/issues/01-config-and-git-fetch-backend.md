# 01 — 전역 자동 Fetch 설정 및 --prune 백엔드 계약

**Spec:** [spec.md](../spec.md)

**What to build:** `AppConfig`에 `gitAutoFetch`(기본 `true`)와 `gitAutoFetchIntervalMs`(기본 `180_000`, 최소 `30_000`) 스키마·검증·정규화를 추가하고 **전역 설정 패널**에서 켜기·끄기 및 주기(1분/3분/5분/10분/30분)를 편집·저장·다중 창 동기화할 수 있게 합니다. 동시에 `GitService`의 Fetch가 기본 원격 대상 `git fetch --prune`을 실행하고, 백그라운드 자동 Fetch 모드에서는 원격 미설정 저장소를 오류 없이 조용히 스킵하는 계약을 제공합니다.

**Blocked by:** None — can start immediately

**Status:** ready-for-agent

- [ ] `AppConfig`에 `gitAutoFetch`(기본 `true`)와 `gitAutoFetchIntervalMs`(기본 `180_000`, 하한 `30_000`)가 추가되어 정규화(`normalizeAppConfig`) 및 엄격 검증(`validateConfigPatch` / `validateConfigRaw`)이 동작한다.
- [ ] **전역 설정 패널**에 `주기적 Git Fetch` 활성화 토글과 주기 선택(1분 / 3분 / 5분 / 10분 / 30분)이 추가되어 변경 시 `config.json`에 저장되고 다른 **메인 창**에도 설정 변경이 전파된다.
- [ ] 기본 원격 대상 `fetch`가 `git fetch --prune`을 실행하여 삭제된 원격 추적 브랜치(`refs/remotes/...`)가 로컬에서 정리된다.
- [ ] 백그라운드 자동 Fetch 계약이 원격(`remote`)이 없는 로컬 전용 저장소에 대해 예외를 던지지 않고 조용히 스킵 결과를 반환하며, 수동 Fetch는 기존처럼 원격 미설정 오류를 반환한다.
- [ ] 실제 임시 bare 원격 Git 샌드박스 테스트 및 설정 검증·패널 테스트가 추가되어 모두 통과한다.
