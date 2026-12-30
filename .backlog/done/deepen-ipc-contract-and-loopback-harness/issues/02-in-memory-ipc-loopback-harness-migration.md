# 02 — 인메모리 IPC 루프백 어댑터 도입 및 테스트 하네스 심화

**Spec:** [spec.md](../spec.md)

**What to build:** Electron IPC 심에 인메모리 `IpcMain`/`IpcRenderer` 루프백 어댑터를 도입해 `inMemoryWikiHarness`가 수동 라우팅 중복 대신 실제 `createWikiApi` → 루프백 어댑터 → 메인 IPC 레지스트리(`register*Ipc`) → 인메모리 백킹 어댑터 경로를 통과하도록 전환하고, 중복된 수동 라우팅 코드를 제거한다.

**Blocked by:** 01-single-source-ipc-contract-and-main-registry

**Status:** resolved

- [x] 인메모리 `IpcMain`/`IpcRenderer` 루프백 어댑터가 구현되어 메인 IPC 레지스트리와 `createWikiApi`를 프로덕션과 동일한 심으로 연결한다.
- [x] `inMemoryWikiHarness`의 버퍼·창·프론트매터·Git 등 수동 IPC 라우팅 중복이 제거되고 실제 `register*Ipc` 핸들러와 인메모리 백킹 어댑터(`SharedDocumentBufferHub`, `WindowSessionCoordinator`, 가상 FS, Git 스텁 등)로 동작한다.
- [x] 렌더러 통합 테스트에서 메인 IPC의 세션·경로 보안 가드(`requireMainSession`, `assertActiveWorkspaceRoot` 등)가 실제로 실행됨을 검증하는 테스트가 통과한다.
- [x] 전체 타입체크, 전체 테스트 스위트(멀티 창·버퍼 동기화·Git·Compare·프론트매터·심볼 탐색·터미널·업데이트), 빌드가 모두 통과한다.

## Comments

- Resolved in commit `6c5c9e9c78ad091ea7e04fa7b05896e2baf56760` (3 review iterations; Standards & Spec both pass; build passed; caught and fixed real `registerBufferIpc` `nonBufferTabCount` forwarding bug).
