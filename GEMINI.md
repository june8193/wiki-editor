# wiki-editor 에이전트 규칙 (GEMINI.md)

## TDD (Test Driven Development) 규칙

- **개발 절차 (Red-Green-Refactor)**:
  1. **Red**: 구현 전 실패하는 테스트를 먼저 작성합니다.
  2. **Green**: 테스트를 통과하는 최소한의 코드를 작성합니다.
  3. **Refactor**: 테스트 통과 상태를 유지하며 코드를 개선(리팩토링)합니다.
- **검증 원칙**: 기능 추가나 버그 수정 완료 시 관련 테스트를 실행해 모두 통과하는지 확인합니다.
- **테스트 격리**: 테스트는 반드시 격리된 환경(임시 디렉토리, 인메모리 등)에서 수행하며, 실제 데이터나 작업 파일에 영향을 주지 않도록 합니다.

## Agent skills

### Issue tracker

Local markdown under `.backlog/<feature-slug>/` (archived to `.backlog/done/<feature-slug>/` when all tickets are completed). See `docs/agents/issue-tracker.md`.

### Triage labels

Default canonical labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (`CONTEXT.md` + `docs/adr/` at repo root). See `docs/agents/domain.md`.

### 사용자 매뉴얼 규칙

- 사용자용 기능이나 단축키를 추가·변경할 때 `docs/manual.md`를 함께 갱신합니다.

## 브라우저 지원 및 런타임 정책

- `wiki-editor`는 **Electron 45 단일 Chromium 런타임 전용** 데스크톱 앱입니다.
- Safari, Firefox, 구버전 브라우저 등을 위한 범용 브라우저 폴백·폴리필은 추가하지 않습니다.
- 자동 테스트 환경(`jsdom`)에 없는 최신 웹 플랫폼 API(예: `<dialog>` `showModal()`/`close()`, Popover `showPopover()`/`hidePopover()`)는 테스트 셋업(`src/renderer/src/test/setup.ts`)의 경량 스텁으로만 보완하며, 프로덕션 코드에는 브라우저 분기나 폴리필을 두지 않습니다.
