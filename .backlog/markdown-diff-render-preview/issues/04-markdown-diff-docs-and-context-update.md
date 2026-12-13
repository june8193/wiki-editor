# 04 — 마크다운 Diff 렌더링 비교 매뉴얼 및 도메인 문서 갱신

**Spec:** [spec.md](../spec.md)

**What to build:** 사용자 매뉴얼(`docs/manual.md`)과 도메인 용어집(`CONTEXT.md`)에 마크다운 **Diff 탭**의 `렌더링 비교` 모드, 헤더 토글 명칭(`[원문 좌우 | 원문 인라인 | 렌더링 비교]`), 프론트매터 변경 카드, 변경 블록 이동, 스크롤 동기화, `Ctrl+F` 찾기 동작을 반영한다.

**Blocked by:** 02-rendered-block-word-diff-and-frontmatter-card, 03-rendered-scroll-sync-and-in-document-find

**Status:** ready-for-agent

- [ ] `docs/manual.md`에 마크다운 **Diff 탭** `렌더링 비교` 사용법, 옵션(변경 이동·스크롤 동기화·프론트매터 카드), 및 기존 원문 모드와의 차이가 명확히 문서화된다.
- [ ] `CONTEXT.md`의 **Diff 탭 / Diff 뷰어** 공식 어휘 설명에 마크다운 `렌더링 비교` 기능이 반영된다.
- [ ] 매뉴얼 관련 기존 테스트(예: `manualDocument.test.ts`) 및 전체 테스트·타입체크(`npm run typecheck`, `npm test`)가 통과한다.
