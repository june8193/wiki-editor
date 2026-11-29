# 02 — GitSession 자동 Fetch 스케줄러 및 헤더 실패 표시 UI

**Spec:** [spec.md](../spec.md)

**What to build:** `GitSession`에 비차단 백그라운드 자동 Fetch 스케줄러(워크스페이스 열기 직후 1회, 활성/보임 창 주기 실행, 비활성 시 일시 정지, 포커스·가시성 복귀 시 `min(60초, 설정 주기)` 쿨다운 보완, 수동 Git 작업 중 스킵 및 오래된 응답 폐기)를 구현합니다. 백그라운드 실패 시 **오류 배너** 없이 `warn` 로그를 남기고 **Git 패널** 헤더(`새로고침` 왼쪽)에 `CloudOff` 경고 아이콘과 실패 시각·사유·`지금 재시도` 팝오버/툴팁을 표시하며, 이후 Fetch·Pull·Sync 성공 또는 워크스페이스 전환 시 자동 해제되도록 연결합니다.

**Blocked by:** 01-config-and-git-fetch-backend

**Status:** ready-for-agent

- [ ] Git 워크스페이스를 열면 초기 상태 확인 후 백그라운드 `git fetch --prune`이 1회 실행되고, 창이 활성/보임 상태인 동안 `gitAutoFetchIntervalMs` 주기로 반복 실행되며, 창이 숨김/비활성 상태일 때는 타이머가 정지된다.
- [ ] 창 포커스 또는 가시성 복귀 시 마지막 완료된 Fetch(자동 Fetch·수동 Fetch·Pull·Sync 포함)로부터 `min(60_000, gitAutoFetchIntervalMs)` 이상 경과했으면 즉시 1회 자동 Fetch가 실행된다.
- [ ] `gitAutoFetch`가 `false`로 설정되거나 비활성화되면 예약된 자동 Fetch가 중단되고, `true` 또는 주기 변경 시 즉시 반영된다.
- [ ] 백그라운드 자동 Fetch는 `isMutating`·`pendingAction`을 잠그거나 로딩 배너를 띄우지 않으며, 수동 Git 작업 진행 중에는 주기를 건너뛰고 완료 전 워크스페이스 전환이나 수동 작업이 개입하면 오래된 결과를 폐기한다.
- [ ] 백그라운드 Fetch 실패 시 **오류 배너**를 띄우지 않고 `warn` 로그를 기록하며, **Git 패널** 헤더의 `새로고침` 버튼 왼쪽에 `CloudOff` 경고 아이콘과 호버/클릭 상세 툴팁(실패 시각·사유·`지금 재시도`)이 표시된다.
- [ ] 원격 미설정 로컬 전용 저장소에서는 실패 경고 아이콘이나 `warn` 로그가 표시되지 않으며, 이후 자동/수동 Fetch·Pull·Sync 성공 또는 워크스페이스 전환 시 실패 표시가 자동으로 사라진다.
- [ ] 가짜 타이머 및 인메모리 하네스를 활용한 `GitSession` 스케줄러·동시성·실패 상태 전이 테스트와 `GitSidebarPanel` 실패 UI·재시도 테스트가 추가되어 모두 통과한다.
