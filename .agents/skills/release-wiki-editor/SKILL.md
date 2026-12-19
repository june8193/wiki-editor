---
name: release-wiki-editor
description: wiki-editor 프로젝트 릴리즈(로컬·원격 브랜치 master 머지, 버전 추천, CHANGELOG 작성, 타입체크·테스트·빌드 검증, release 커밋·태그·푸시 및 머지된 브랜치·워크트리 정리). Use when releasing a new version, cutting a release, or publishing updates for wiki-editor.
---

# wiki-editor 릴리즈 관리 (release-wiki-editor)

릴리즈 시작 시 로컬·원격 브랜치를 `master`에 동기화·머지하고, 직전 릴리즈 이후 `master` 브랜치의 변경 내역(병렬 머지 및 백로그 포함)을 분석하여 버전을 산출한 뒤, 사용자 승인 하에 안전하게 릴리즈 커밋·태그·푸시 및 머지된 브랜치·워크트리 정리를 완료하는 6단계 절차입니다.

---

### 1단계: Pre-flight 점검 및 브랜치 동기화·머지 (Sync & Merge)
릴리즈를 시작하기 전 메인 작업 트리의 안전성을 확인하고, 로컬·원격의 모든 깨끗한 변경사항을 `master` 브랜치에 머지합니다.

1. **메인 워크트리 점검**:
   ```powershell
   git status --porcelain
   git branch --show-current
   ```
   - 메인 저장소에 미커밋 또는 미추적 파일이 존재하면 릴리즈를 중단하고 사용자에게 정리를 요청합니다.
   - 현재 브랜치가 `master`가 아니면 `git switch master`로 전환합니다(전환 실패 시 중단).
2. **원격 최신화 및 대상 수집**:
   ```powershell
   git fetch origin --prune
   git merge origin/master
   git branch --format="%(refname:short)"
   git branch -r --format="%(refname:short)"
   git worktree list --porcelain
   ```
   - `origin/master`를 로컬 `master`에 먼저 동기화합니다.
   - 보호 대상은 **`master`만** 해당합니다. 나머지 모든 로컬 브랜치, `origin/master`·`origin/HEAD`를 제외한 원격 브랜치(`origin/*`), 보조 워크트리를 수집합니다(이미 `master`에 머지되어 앞선 커밋이 0개인 잔여 브랜치·워크트리도 정리 대상에 포함).
3. **보조 워크트리 Dirty 필터링**:
   - 각 보조 워크트리 경로에 대해 미커밋·미추적 변경사항을 확인합니다:
     ```powershell
     git -C "<worktree-path>" status --porcelain
     ```
   - 출력이 비어 있지 않으면(dirty) 해당 워크트리와 체크아웃된 브랜치(및 대응하는 `origin/<branch>`가 있다면 함께)를 **제외(스킵) 목록**에 사유와 함께 기록하고, 머지와 삭제 대상 모두에서 제외합니다.
4. **순차 머지 및 충돌 해결**:
   - 제외 목록에 없는 모든 로컬 브랜치와 원격 전용/앞선 원격 브랜치(`origin/<branch>`)를 `master`에 순차 머지합니다:
     ```powershell
     git merge <ref>
     ```
   - 이미 `master`에 머지되어 앞선 커밋이 0개인 깨끗한 브랜치·워크트리는 별도 머지 커밋 없이 바로 **6단계 삭제 예정 목록**에 추가합니다.
   - **머지 충돌 발생 시**: 코드 맥락을 바탕으로 충돌을 직접 해결하고 `git add`로 스테이징한 뒤 머지 커밋을 완료합니다. 충돌이 발생한 브랜치명, 파일 목록, 해결 근거를 기록하여 3단계 승인 보고에 명시합니다(이후 5단계 검증 게이트에서 검증). 단, 사용자 의도 확인 없이는 해결이 불가능할 정도로 모호한 충돌인 경우에만 `git merge --abort` 후 사용자에게 확인을 요청합니다.
- **완료 검증 조건 (Completion Criterion)**:
  - [ ] 메인 워크트리가 깨끗(`working tree clean`)하고 `master` 브랜치에 있음이 확인됨
  - [ ] `git fetch origin --prune` 및 `origin/master` 동기화 완료
  - [ ] 모든 보조 워크트리의 dirty 여부 점검 완료 (dirty 항목은 제외 목록에 기록)
  - [ ] 제외 대상을 뺀 모든 로컬·원격 브랜치가 `master`에 머지됨 (충돌 해결 내역 및 6단계 삭제 예정 목록 기록 완료)

---

### 2단계: Diff Audit (변경 내역 및 `.backlog/done/` 매핑)
1단계 머지가 반영된 `master` 기준으로 직전 릴리즈 이후의 모든 커밋과 완료된 백로그 문서를 수집합니다.

1. **직전 릴리즈 기준점 및 현재 버전 확인**:
   - `package.json`에서 현재 `"version"` 확인
   - 직전 릴리즈 커밋 해시 탐색:
     ```powershell
     git log --grep="release:" -n 1 --format="%H %s"
     ```
2. **커밋 및 머지 내역 전수 수집**:
   - 직전 릴리즈 커밋이 있으면 `<LAST_RELEASE_HASH>..HEAD`, 최초 릴리즈라면 전체 `HEAD` 커밋을 수집합니다:
   ```powershell
   git log <LAST_RELEASE_HASH>..HEAD --oneline
   git log <LAST_RELEASE_HASH>..HEAD --merges --oneline
   ```
3. **완료된 백로그 문서 매핑**:
   - 이번 릴리즈에 포함된 `.backlog/done/<feature-slug>/spec.md` 및 `issues/*.md` 경로를 확인합니다.
- **완료 검증 조건 (Completion Criterion)**:
  - [ ] 직전 릴리즈 커밋 해시(또는 최초 릴리즈 여부) 및 현재 버전 확인 완료
  - [ ] 신규 커밋 및 머지 내역 전수 수집 완료
  - [ ] 해당되는 기능별 백로그 문서(`.backlog/done/<feature-slug>/spec.md`) 매핑 완료

---

### 3단계: Approval Gate (SemVer 버전 제안 · CHANGELOG 초안 · 머지/정리 내역 보고 및 대기)
수집된 변경사항을 바탕으로 [SemVer](https://semver.org/lang/ko/) 기준의 다음 버전을 산출하고 사용자 승인을 구합니다.

> [!IMPORTANT]
> **승인 전까지는 버전 파일·`CHANGELOG.md` 수정, 릴리즈 커밋·태그·푸시, 브랜치·워크트리 삭제를 일절 수행하지 않습니다.**
> 파일 수정 및 후속 단계(4~6단계) 진행은 반드시 사용자의 명시적인 승인 답변을 수신한 직후에만 시작합니다.

1. **사용자 보고 항목 작성**:
   - **1단계 동기화·머지 결과**: `master`에 머지된 로컬·원격 브랜치 목록, 머지 충돌 해결 내역(발생한 경우 파일·해결 내용), dirty 상태로 제외(스킵)된 워크트리·브랜치 목록 및 사유
   - **6단계 Ship 완료 후 삭제 예정 목록**: 정리될 보조 워크트리, 로컬 브랜치, 원격 브랜치(`origin/*`) 목록
   - 현재 버전 및 추천 신규 버전 (Major/Minor/Patch 판정 근거 제시)
   - 주요 변경 내역 요약 (머지된 기능 및 `.backlog/done/` 링크 목록)
   - **`CHANGELOG.md` 반영 예정 초안 전문**
2. **사용자 승인 요청 및 대기**:
   - 위 내용을 최종 답변 메시지로 사용자에게 제시하고 승인 여부를 질문합니다.
   - **질문 제시 후 추가 도구 호출 없이 해당 턴을 종료하여 사용자의 승인 응답을 기다립니다.**
- **완료 검증 조건 (Completion Criterion)**:
  - [ ] 1단계 머지 결과·충돌 해결 내역·제외 목록 및 6단계 삭제 예정 목록이 보고됨
  - [ ] 변경 요약, 권장 버전, `CHANGELOG.md` 초안 전문이 사용자에게 보고됨
  - [ ] 사용자로부터 버전, 초안 및 후속 진행에 대한 명시적 승인 응답을 수신함

---

### 4단계: Changelog & Version Bump (버전 범프 및 `CHANGELOG.md` 반영)
사용자가 승인한 버전을 프로젝트 파일에 반영합니다.

1. **`CHANGELOG.md` 업데이트**:
   - [Keep a Changelog](https://keepachangelog.com/ko/1.1.0/) 양식을 준수하여 구분선(`---`) 바로 아래에 신규 버전 섹션을 추가합니다 (`CHANGELOG.md`가 없으면 표준 헤더와 함께 생성합니다):
     ```markdown
     ## [X.Y.Z] - YYYY-MM-DD
     ### Added
     - 추가 기능 요약 ([상세 스펙](.backlog/done/<feature-slug>/spec.md))
     ### Changed
     - 변경 사항 요약
     ### Fixed
     - 버그 수정 요약
     ```
2. **버전 파일 갱신**:
   - 승인된 버전으로 `package.json`과 `package-lock.json`을 갱신합니다:
     ```powershell
     npm version X.Y.Z --no-git-tag-version
     ```
- **완료 검증 조건 (Completion Criterion)**:
  - [ ] `CHANGELOG.md`에 올바른 서식의 릴리즈 섹션이 작성됨
  - [ ] `package.json` 및 `package-lock.json`의 `version` 필드가 신규 버전으로 갱신됨

---

### 5단계: Verification (타입체크·테스트 및 빌드 검증)
1단계 머지 및 충돌 해결 결과와 버전 범프를 포함하여, 릴리즈 커밋 생성 전 타입체크·테스트·프로덕션 빌드가 모두 통과하는지 검증합니다.

1. **타입체크·테스트 및 프로덕션 빌드**:
   ```powershell
   npm run typecheck
   npm test
   npm run build
   ```
- 검증 중 하나라도 실패할 경우 커밋을 중단하고 즉시 사용자에게 실패 로그를 보고합니다.
- **완료 검증 조건 (Completion Criterion)**:
  - [ ] `npm run typecheck`, `npm test`, `npm run build` 결과 0 failures로 전체 통과

---

### 6단계: Ship & Cleanup (`release: vX.Y.Z` 커밋·태그·푸시 및 브랜치·워크트리 삭제)
모든 검증을 마친 후 원자적 릴리즈 커밋과 태그를 발행하여 `origin/master`에 반영하고, 머지 완료된 보조 워크트리와 로컬·원격 브랜치를 일괄 정리합니다.

1. **커밋 및 태그 생성**:
   ```powershell
   git add package.json package-lock.json CHANGELOG.md
   git commit -m "release: vX.Y.Z"
   git tag -a "vX.Y.Z" -m "release: vX.Y.Z"
   ```
2. **원격 저장소 푸시**:
   ```powershell
   git push origin master --follow-tags
   ```
3. **머지 완료된 워크트리 및 로컬·원격 브랜치 정리** (`git push` 성공 직후 실행):
   1. 삭제 예정 보조 워크트리마다 `git -C "<worktree-path>" status --porcelain`을 재확인하여 여전히 깨끗한 경우에만 삭제합니다(그사이 변경사항이 생겼으면 삭제를 스킵하고 보고):
      ```powershell
      git worktree remove "<worktree-path>"
      ```
   2. 워크트리 메타데이터를 정리합니다:
      ```powershell
      git worktree prune
      ```
   3. 삭제 예정 로컬 브랜치를 안전한 `-d` 옵션으로 삭제합니다(`-D` 사용 금지):
      ```powershell
      git branch -d <branch>
      ```
   4. `origin`에 존재하는 삭제 예정 원격 브랜치를 삭제합니다:
      ```powershell
      git push origin --delete <branch>
      ```
   - 개별 삭제가 실패하더라도 나머지 대상 정리를 계속 진행하고, 실패·스킵 내역을 최종 보고에 포함합니다.
4. **완료 보고**:
   - 배포 버전, 커밋 해시, 태그(`vX.Y.Z`), 릴리즈 요약, 삭제된 워크트리·로컬·원격 브랜치 목록(및 스킵/실패 항목이 있다면 사유)을 최종 안내하고, 태그(`vX.Y.Z`) 푸시로 트리거되는 GitHub Actions 릴리즈 워크플로우(`.github/workflows/release.yml`)의 빌드 및 GitHub Releases 공개 업로드 결과를 확인하도록 안내합니다.
- **완료 검증 조건 (Completion Criterion)**:
  - [ ] `release: vX.Y.Z` 커밋 및 `vX.Y.Z` 태그가 로컬에 생성됨
  - [ ] `origin/master` 및 태그 푸시가 성공함
  - [ ] 삭제 예정이던 깨끗한 보조 워크트리 및 로컬·원격 브랜치 정리가 완료되고 결과가 보고됨
