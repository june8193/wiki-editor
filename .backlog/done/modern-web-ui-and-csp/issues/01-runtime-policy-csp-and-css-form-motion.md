# 01 — 브라우저 정책·렌더러 CSP·CSS/폼/모션 현대화

**Spec:** [spec.md](../spec.md)

**What to build:** Electron 45 단일 Chromium 런타임 정책을 `GEMINI.md`에 명문화하고, 후속 모달·팝오버 테스트를 위한 경량 `dialog`/`popover` 테스트 스텁을 준비한다. 동시에 프로덕션 렌더러에 실용적 엄격 CSP(개발 모드 Vite HMR 분리)를 적용하고, **Git 패널** 커밋 입력 `field-sizing: content`, **업데이트 배너** `prefers-reduced-motion` 대응 및 네이티브 `<progress>`, `color-scheme` 메타·`light-dark()` 토큰 통합·`accent-color`·`scrollbar-color`를 E2E로 동작하게 만든다.

**Blocked by:** None — can start immediately

**Status:** resolved

- [x] `GEMINI.md`에 Electron 45 단일 런타임 전용 정책(범용 브라우저 폴백·폴리필 생략, 테스트 환경 경량 스텁만 허용)이 명시된다.
- [x] 테스트 셋업에 네이티브 `<dialog>`(`showModal`/`close`) 및 Popover(`showPopover`/`hidePopover`) 경량 스텁이 추가되어 기존 테스트가 깨지지 않고 후속 티켓에서 재사용 가능하다.
- [x] 프로덕션 렌더러 응답에 실용적 엄격 CSP(`default-src 'self'`, `script-src 'self'`, `style-src 'self' 'unsafe-inline'`, `img-src 'self' wiki-asset: data: blob:`, `font-src 'self' data:`, `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'`)가 적용되고 개발 모드(Vite HMR)는 분리되어 단위 테스트로 양쪽 분기가 검증된다.
- [x] **Git 패널** 커밋 입력 `<textarea>`가 `field-sizing: content` 기반으로 전환되고 명령형 `scrollHeight` 높이 재계산 효과가 제거된다.
- [x] **업데이트 배너** 회전 애니메이션이 `prefers-reduced-motion`을 존중하고, 다운로드 진행률이 네이티브 `<progress max={100}>` 요소로 교체되어 기존 접근성·진행률 테스트를 통과한다.
- [x] HTML 문서에 `<meta name="color-scheme" content="light dark">`가 선언되고, 중복 라이트/다크 색상 토큰이 `light-dark()` 단일 블록으로 통합되며 `:root`에 `accent-color`와 대비 기준(3:1 이상)을 만족하는 `scrollbar-color`·`scrollbar-width`가 적용된다.
- [x] 타입체크와 관련 테스트 및 빌드가 모두 통과한다.

## Comments

- Resolved in commit `056139175c06bcf7460dcf741357787ea3553e4` (2 review iterations; Standards & Spec both 0 actionable issues).
