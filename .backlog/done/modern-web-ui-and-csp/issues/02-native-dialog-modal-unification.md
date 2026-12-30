# 02 — 네이티브 `<dialog>` 기반 모달·확인 다이얼로그 통합

**Spec:** [spec.md](../spec.md)

**What to build:** **확인 다이얼로그**, **전역 설정 패널**, **스키마 관리 모달**, **심볼 검색 팔레트**, Stash 입력 다이얼로그, 매뉴얼 모달을 네이티브 `<dialog>` + `showModal()` Top Layer 기반 공통 모달 모듈로 통합한다. 수동 `z-index` 적층과 중복 ARIA·`Escape` 리스너를 제거하고 `closedby`와 `overscroll-behavior: contain`을 적용하며, 위험(`danger`) **확인 다이얼로그**의 기본 포커스를 `취소` 버튼으로 이동(일반 `primary` 확인은 유지)하고 `docs/manual.md`를 갱신한다.

**Blocked by:** 01-runtime-policy-csp-and-css-form-motion

**Status:** resolved

- [x] 모든 모달(**확인 다이얼로그**, **전역 설정 패널**, **스키마 관리 모달**, **심볼 검색 팔레트**, Stash 입력 다이얼로그, 매뉴얼 모달)이 네이티브 `<dialog>` + `showModal()`로 열리고 닫힌다.
- [x] 모달에 중복 `role="dialog"`/`aria-modal`이 제거되고, 모달 간 계층이 Top Layer로 처리되어 수동 `z-index` 적층 규칙이 제거된다.
- [x] 닫기 정책이 `closedby`(`any`/`closerequest`/`none`)로 명시되고, `dialog:modal`·`dialog::backdrop`에 `overscroll-behavior: contain`이 적용되며, `isDismissDisabled` 상태에서는 닫기가 차단된다.
- [x] **확인 다이얼로그**에서 `confirmTone === 'danger'`일 때는 `취소` 버튼에 기본 포커스(`autoFocus`)가 잡히고, 일반 `primary` 톤에서는 확인 버튼 기본 포커스가 유지된다.
- [x] 변경된 위험 확인 대화상자 키보드 포커스 동작이 `docs/manual.md`에 반영된다.
- [x] 관련 모달·**확인 다이얼로그**·**심볼 검색 팔레트** 테스트 및 전체 타입체크·테스트가 통과한다.

## Comments

- Resolved in commit `087c314` (2 review iterations; 165/165 test files, 1,182/1,182 tests passed; Standards & Spec both pass).
