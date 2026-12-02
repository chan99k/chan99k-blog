# 로컬 연습 런타임 (ADR-039)

개인 Claude 구독으로 면접을 연습한다. **API 종량과금이 발생하지 않는다.**

## 쓰는 법

터미널 두 개가 필요하다.

```bash
# 1) 레포 루트 — 화면(Next dev)
npm run dev

# 2) workers/interview — 면접 API + 프록시
npm run local
```

그리고 브라우저로 **`http://127.0.0.1:8788/admin`** 에 먼저 들어간다. owner 쿠키를 받고
`/interview`로 넘어가며, 그때부터 면접이 된다. `:3000`으로 직접 들어가면 API가 다른 오리진이라
쿠키가 실리지 않는다 — `:8788`만 쓴다.

선행 조건:

- `claude` CLI가 로그인돼 있어야 한다 (`claude` 실행 후 `/login`).
  `ANTHROPIC_API_KEY`는 필요 없다
- 글 코퍼스를 쓰려면 레포 루트에서 `npm run build` (`.velite/posts.json` 생성).
  없으면 경고만 뜨고 글 없이 면접이 돈다
- 페르소나는 레포 루트 `SOUL.md`를 읽는다

환경변수(전부 선택):

| 변수 | 기본값 | 용도 |
|---|---|---|
| `PORT` | `8788` | 연습 서버 포트 |
| `NEXT_DEV_ORIGIN` | `http://127.0.0.1:3000` | 정적 화면 프록시 대상 |
| `CLAUDE_MODEL` | `sonnet` | 면접관 모델 |

## 알아둘 것

- **이것은 검증 수단이 아니다.** 저장소가 메모리, 모델 호출이 서브프로세스, 인증이 로컬
  쿠키로 바뀌어 있다. 배포 전 통합 검증은 `wrangler dev`로 한다
- 서버를 끄면 세션 이력이 사라진다 (in-memory). 연습 기록 보존은 9단계(practices)와 함께
- **owner 전용이다.** reviewer 레코드를 만들 수단이 로컬에 없고, 서버는 `127.0.0.1`에만
  바인딩한다. 개인 구독을 타인에게 제공하는 경로로 쓰지 않는다
- 비용은 0이지만 **Claude Code 5시간 한도와 같은 통을 쓴다** — 연습이 본인 개발 작업의
  한도를 갉아먹는다

## 이 디렉터리가 `src/` 밖에 있는 이유

`node:child_process`가 Workers 런타임에 없다. `src/**`에서 이곳이나 `node:*`를 참조하면
`wrangler deploy`가 깨지므로 ESLint가 막는다(`eslint.config.mjs`의 `NODE_FREE`).
경계를 고칠 때는 probe 파일로 규칙이 실제로 발화하는지 확인한다 — flat config는 겹치는
`files`에서 뒤 블록이 규칙을 대체해, 무심코 계층 검사를 지울 수 있다.
