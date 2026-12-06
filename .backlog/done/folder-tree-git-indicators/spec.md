# Spec: 폴더 트리 Git 미추적·무시 항목 시각 구분 (Folder Tree Git Indicators)

## Problem Statement (문제 정의)

현재 **탐색기 뷰**의 **폴더 트리**는 모든 파일과 폴더를 동일한 기본 스타일로 표시합니다. 이 때문에 사용자는 `.gitignore`로 추적 제외된 폴더·파일(`node_modules`, `dist`, `.env.local` 등)과 아직 `git add`되지 않은 새 미추적(Untracked) 파일·폴더를 **Git 패널**로 이동하지 않고는 한눈에 구분하기 어렵습니다.

## Solution (해결 방안)

Git 저장소가 열린 워크스페이스의 **폴더 트리**에 VS Code 스타일의 시각적 구분을 기본 활성화합니다.

- **무시됨(Ignored)**: `.gitignore`에 의해 추적 제외된 파일·폴더(및 그 하위 항목 전체)를 흐리게 표시하여 관리 대상 문서와 즉시 구분합니다.
- **미추적(Untracked)**: 아직 Git에 추가되지 않은 새 파일은 초록색 이름과 우측 끝 `U` 배지로, 미추적 파일을 하나 이상 포함한 상위 폴더는 초록색 이름과 우측 끝 초록 점(`•`)으로 표시합니다.
- **실시간 동기화**: 기존 `GitSession`의 자동 상태 갱신 흐름(워크스페이스 열기·저장·파일 감시·Git 작업)을 그대로 활용해 별도 폴링이나 설정 토글 없이 최신 상태를 유지합니다.

## User Stories (사용자 스토리)

1. As a 위키 사용자, I want `.gitignore`에 의해 무시된 파일과 폴더(및 그 하위 항목 전체)가 **폴더 트리**에서 흐리게 표시되기를, so that 빌드 산출물·의존성 폴더 등을 실제 관리 대상 문서와 즉시 구분할 수 있다.
2. As a 위키 사용자, I want 아직 Git에 추가되지 않은 미추적(Untracked) 파일이 **폴더 트리**에서 초록색 이름과 우측 끝 `U` 배지로 표시되기를, so that 새로 작성한 문서를 **Git 패널**로 이동하지 않고도 파악할 수 있다.
3. As a 위키 사용자, I want 하위에 미추적 파일이 하나라도 들어있는 상위 폴더가 초록색 이름과 우측 끝 초록 점(`•`)으로 표시되기를, so that 폴더가 접혀 있어도 내부에 미추적 새 파일이 있음을 인지할 수 있다.
4. As a 위키 사용자, I want 파일 생성·저장·삭제·Stage·Unstage·Commit·Discard·`.gitignore` 수정 시 **폴더 트리**의 시각 구분이 수동 새로고침 없이 자동으로 갱신되기를, so that 항상 최신 Git 추적 상태를 신뢰할 수 있다.
5. As a 위키 사용자, I want 무시된 파일을 열어 현재 활성 탭이 되었을 때도 가독성이 유지되고, 라이트/다크 테마 모두에서 색상 대비가 적절히 유지되기를, so that 어떤 테마와 편집 상태에서도 파일명을 편하게 읽을 수 있다.
6. As a 위키 사용자, I want 비-Git 폴더나 `.gitignore`에 해당하지 않는 빈 폴더에서는 불필요한 표시가 나타나지 않고, Git 저장소의 하위 디렉토리를 워크스페이스로 연 경우에도 정확히 구분되기를, so that 워크스페이스 구조와 무관하게 일관된 경험을 얻을 수 있다.

## Implementation Decisions (구현 결정사항)

### 1. Git 상태 계약 확장 (`GitStatus` & Porcelain 파싱)
- `GitService`의 상태 조회 명령에 `--ignored=matching` 옵션을 추가합니다(`node_modules/` 같은 대규모 무시 폴더를 디렉토리 1줄로만 반환해 성능을 유지합니다).
- Porcelain v2 `-z` 파서에서 `! <path>` 레코드를 파싱하여 `GitStatus`에 `ignored: string[]` 필드를 추가합니다(폴더 무시 항목은 Git 출력의 후행 `/`를 보존하거나 디렉토리 여부를 구분 가능하게 유지합니다).
- `ignored` 항목은 로컬 변경 파일 수(`getGitChangedCount`)나 **Changes 섹션**의 Stage/Commit/Discard/Stash 대상에 포함하지 않습니다.

### 2. 폴더 트리 데코레이션 해석 규칙 (순수 모듈)
*(UI 프로토타입에서 확정된 상태 형태)*
```ts
type FolderTreeGitDecoration = 'ignored' | 'untracked' | 'contains-untracked' | null
```
- 비-Git 저장소(`!status.isRepo`) 또는 `repoRoot` 미존재 시 모든 항목은 `null`입니다.
- 워크스페이스가 저장소의 하위 디렉토리(`repoRoot !== workspaceRoot`)인 경우 기존 저장소-워크스페이스 상대 경로 변환 규칙과 플랫폼 대소문자/구분자 정규화를 적용해 정확히 매칭합니다.
- **Ignored 전파**: 어떤 경로가 `ignored` 항목과 일치하거나 `ignored` 디렉토리의 하위 경로인 경우 `'ignored'`로 판정합니다.
- **Untracked 및 상위 폴더 전파**: `untracked` 파일 경로와 일치하는 파일은 `'untracked'`, 하나 이상의 `untracked` 파일을 하위에 포함하는 모든 조상 폴더는 `'contains-untracked'`로 판정합니다.
- **우선순위**: `'ignored'`가 최우선이며, `.gitignore`에 해당하지 않는 빈 폴더는 `null`(기본 스타일)을 유지합니다.

### 3. 시각적 표현 및 테마 규칙 (VS Code 스타일, 프로토타입 A안 확정)
- **Ignored 파일·폴더**: `--text-secondary` + 낮은 opacity(약 `0.52`), 현재 활성 파일(`is-active-file`)인 경우 `--accent-color` + 상향된 opacity(약 `0.78`)로 가독성을 유지합니다.
- **Untracked 파일**: `--git-status-added`(초록) 이름 색상 + 행 우측 끝 고정폭 `U` 배지(활성 파일일 때는 활성 강조색을 우선 유지하되 `U` 배지는 표시합니다).
- **Untracked 포함 폴더 (`contains-untracked`)**: `--git-status-added`(초록) 이름 색상 + 행 우측 끝 초록 점(`•`) 인디케이터를 표시합니다.
- 각 상태 행에 상태 설명 툴팁(`title`)과 스크린 리더용 접근성 정보를 제공합니다.
- 별도 전역 설정 토글 없이 Git 저장소에서 항상 활성화합니다.

### 4. 실시간 동기화 및 문서화
- 기존 `GitSession`의 워크스페이스 열기·파일 저장·파일 감시(watch)·Git 작업 후 `status` 갱신 결과를 **메인 창**에서 **폴더 트리**로 전달하여 추가 폴링 없이 실시간 동기화합니다.
- 저장소 규칙에 따라 공식 어휘(`CONTEXT.md`)의 **폴더 트리** 설명과 사용자 매뉴얼(`docs/manual.md`)을 함께 갱신합니다.

## Testing Decisions (테스트 결정사항)

- **검증 기준**: 내부 구현 세부사항이 아닌 공개 인터페이스와 사용자 관점의 외부 관찰 동작을 검증합니다.
- **사전 합의된 테스트 심 (Pre-agreed Seams)**:
  1. **`GitService.status` & Porcelain v2 파서 (임시 Git 테스트 샌드박스)**: Catches 실제 `git status --porcelain=v2 --branch -z --untracked-files=all --ignored=matching`의 `! ` 무시 파일·폴더(대규모 폴더 1줄 매칭 포함), `? ` 미추적 파일, 비-ASCII/공백 경로, 서브디렉토리 워크스페이스, 비-Git 폴더 판정 및 `getGitChangedCount` 미포함 회귀 / Misses 렌더러 폴더 트리 매핑 로직과 DOM 스타일·배지 렌더링.
  2. **폴더 트리 Git 데코레이션 순수 해석 인터페이스**: Catches `repoRoot !== workspaceRoot` 경로 변환, Windows 경로 대소문자/구분자 정규화, Ignored 폴더 하위 전파, Untracked 상위 폴더 전파, 우선순위, 빈 폴더 및 비-Git 기본값 회귀 / Misses 실제 `git` 프로세스 출력 형식과 컴포넌트 렌더링·실시간 세션 갱신.
  3. **`MainAppShell` / `FolderTreeSidebar` 통합 렌더링 심 (인메모리 하네스)**: Catches **탐색기 뷰** DOM의 Ignored 흐림·Untracked 초록/`U` 배지·상위 폴더 초록 점(`•`)·활성 파일 가독성·툴팁/접근성 표시 및 파일 생성·Stage·Commit·워크스페이스 전환 시 실시간 갱신 회귀 / Misses 실제 `git` CLI 실행 및 브라우저 픽셀 대비.
- **참고할 기존 테스트 패턴 (Prior art)**:
  - 임시 Git 샌드박스 상태 테스트 패턴
  - 순수 유틸 단위 테스트 패턴
  - 인메모리 하네스 기반 앱/사이드바 통합 테스트 패턴

## Out of Scope (범위 제외 사항)

- Modified(`M`), Staged(`A`), Deleted(`D`), Conflict(`C`) 등 전체 Git 상태 데코레이션의 **폴더 트리** 표시
- 전역 설정 패널의 표시 on/off 토글
- `.gitignore` 항목을 **폴더 트리**에서 완전히 숨기는 필터링 기능
- 추적 파일과 미추적 파일이 섞인 폴더와 전부 미추적인 폴더의 별도 스타일 분리

## Further Notes (기타 참고사항)

- `--ignored=matching`을 사용하여 `node_modules` 등 수만 개 파일이 들어있는 무시 디렉토리에서도 Git 상태 조회 지연과 메모리 증가를 방지합니다.
- 기존 **Git 패널**(**Changes 섹션**, **액티비티 바** 변경 파일 수 배지, Discard/Stash 대상 판정)은 `ignored` 목록에 영향을 받지 않아야 합니다.
