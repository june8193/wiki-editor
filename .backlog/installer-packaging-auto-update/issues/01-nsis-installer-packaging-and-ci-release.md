# 01 — Windows NSIS 설치파일 패키징 · GitHub 자동 릴리즈 CI · 릴리즈 스킬 연동

**Spec:** [spec.md](../spec.md)

**What to build:** `electron-builder`가 Windows NSIS 설치 마법사(`wiki-editor-Setup-${version}.exe`, 사용자별 설치, 경로 선택 및 바탕화면·시작메뉴 바로가기, GitHub Publish 설정)를 빌드하도록 구성하고, `v*` 태그 푸시 시 `windows-latest`에서 검증·`CHANGELOG.md` 버전 섹션 추출·NSIS 빌드·GitHub Releases 즉시 공개(Published) 업로드를 수행하는 CI 워크플로우를 구축하며, `release-wiki-editor` 스킬이 `vX.Y.Z` 태그 생성 및 푸시를 자동 수행하도록 연동합니다.

**Blocked by:** None — can start immediately

**Status:** ready-for-agent

- [ ] Windows 빌드 타깃이 `nsis`로 설정되고, 설치 마법사(`oneClick: false`), 사용자별 설치(`perMachine: false`), 설치 경로 변경 허용, 바탕화면·시작메뉴 바로가기(`Wiki Editor`), 산출물 파일명 규칙, GitHub Publish(`june8193/wiki-editor`, `releaseType: "release"`) 및 인스톨러 빌드 스크립트가 구성된다(기존 로컬 언팩 `--dir` 스크립트 유지).
- [ ] `electron-updater`와 `node-pty`만 런타임 의존성으로 유지되며, 패키징 매니페스트 테스트가 새 NSIS/Publish/의존성 규칙을 검증해 통과한다.
- [ ] `CHANGELOG.md`에서 지정 버전(`## [X.Y.Z]`)의 릴리즈 노트 섹션을 추출하는 유틸리티와 단위 테스트가 추가되어 정상·누락 케이스를 검증한다.
- [ ] `v*` 태그 푸시로 트리거되는 GitHub Actions 릴리즈 워크플로우가 `typecheck` → `test` → `build` 통과 후 추출된 릴리즈 노트와 함께 인스톨러(`.exe`), `.blockmap`, `latest.yml`을 즉시 공개(Published) GitHub Release로 업로드하도록 구성되고 워크플로우 계약 테스트가 통과한다.
- [ ] `release-wiki-editor` 스킬 6단계(Ship)가 `release: vX.Y.Z` 커밋 후 annotated tag `vX.Y.Z`를 생성해 `origin master`와 함께 푸시하고 CI 릴리즈 확인을 안내하도록 갱신된다.
