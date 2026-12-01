# Issue tracker: Jira

이 저장소의 이슈와 스펙은 Jira 프로젝트 `C9K` 에 있다. Atlassian MCP 도구를 쓴다. `gh` CLI 와 GitHub Issues 는 쓰지 않는다.
site 는 하드코딩하지 않고 `getAccessibleAtlassianResources` 로 cloudId 를 얻는다.

## 범위

프로젝트 `C9K` 에는 이 저장소와 무관한 개인 티켓이 섞여 있다. 이 저장소의 작업은 에픽 `C9K-11` 아래 이슈다.
스킬은 항상 이 범위로 좁혀 읽고 쓴다. 기본 JQL 접두는 `project = C9K AND parent = C9K-11` 이다.
에픽 `C9K-11` 밖의 티켓은 triage 하지 않고 건드리지 않는다.

예외는 `/wayfinder` 지도다. Jira 에서 에픽은 다른 에픽의 자식이 될 수 없으므로 지도 에픽(라벨 `wayfinder:map`)은 `C9K-11` 밖의 별도 에픽이다. 지도 에픽과 그 자식 이슈(`parent = <지도>`)는 이 저장소의 작업으로 본다. 지도의 JQL 범위는 `project = C9K AND parent = <지도 에픽 키>` 이다.

## 쓰기는 항상 먼저 사용자에게 확인한다

만들기, 수정, 상태 전환, 댓글, 라벨 변경은 모두 외부에 보이는 쓰기다. 읽기는 자유롭지만 쓰기는 내용을 보여 주고 사용자 승인을 받은 뒤 실행한다.

## Conventions

- **Create**: `createJiraIssue`, project `C9K`, parent `C9K-11`. 유형은 작업, 스토리, 버그. 제목은 `[영역] 문장` 형식(예: `[블로그] ...`, `[면접] ...`).
- **Read**: `getJiraIssue`, 댓글은 `listJiraIssueComments`.
- **List**: `searchJiraIssuesUsingJql`. 범위 접두를 항상 붙이고 필요하면 `labels`, `status` 조건을 더한다.
- **Comment**: `addOrEditJiraIssueComment`.
- **Apply / remove labels**: `editJiraIssue` 의 labels. Jira 라벨에는 공백을 쓸 수 없다.
- **Transition / close**: `transitionJiraIssue`. 상태는 `해야 할 일` → `진행 중` → `완료`. 닫을 때는 댓글을 먼저 남기고 `완료` 로 전환한다.

## 이슈 유형과 상태

- 유형: 작업(소규모 개별 업무), 스토리(사용자 목표 기능), 버그, 에픽.
- 상태: `해야 할 일`, `진행 중`, `완료`.

## When a skill says "publish to the issue tracker"

`C9K-11` 아래에 이슈를 만든다(사용자 확인 후).

## When a skill says "fetch the relevant ticket"

`getJiraIssue` 로 키(예: `C9K-366`)를 읽는다.

## Wayfinding operations

`/wayfinder` 가 쓴다. 아래 링크 유형 이름(Blocks)은 이 사이트에서 확인하지 못했으므로 처음 쓸 때 확인한다.

- **Map**: 라벨 `wayfinder:map` 을 단 에픽. 본문에 Notes / Decisions-so-far / Fog 를 둔다.
- **Child ticket**: 부모를 map 에픽으로 둔 이슈. 라벨 `wayfinder:<type>`(`research`/`prototype`/`grilling`/`task`). 맡으면 담당자를 지정한다.
- **Blocking**: Jira 이슈 링크(`Blocks`)로 표현한다. 열린 blocker 가 없으면 unblocked 이다.
- **Frontier query**: `parent = <map> AND statusCategory != Done AND assignee is EMPTY` 로 찾고, 열린 blocker 가 있는 것은 뺀다. map 순서의 첫 번째가 이긴다.
- **Claim**: 담당자를 본인으로 지정한다(세션의 첫 쓰기, 사용자 확인 후).
- **Resolve**: 답을 댓글로 남기고 `완료` 로 전환한 뒤, map 본문의 Decisions-so-far 에 포인터를 덧붙인다.
