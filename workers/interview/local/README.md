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

## 인용 지지 검사 (`npm run support-check`, C9K-546)

채용자 채팅 답의 문장이 인용한 문단에 실제로 기대는지 오프라인으로 잰다. 연습 서버와 따로 돈다.
실제 `answerChat` 을 owner 경로(턴 계량 없음, 기록 없음)로 메모리 코퍼스(`.velite/public-corpus.json`) 위에서 돌리고,
문장마다 판정 모델이 supports, contradicts, unsupported 확률을 낸다. 수락 임계 이상은 자동 통과, 거절 임계 이하는
자동 거절, 그 사이는 사람에게 미룬다(defer).

```bash
cd workers/interview
ANTHROPIC_API_KEY=... npm run support-check -- --questions <질문 파일> --out <결과.jsonl>
npm run support-check -- --agreement <사람이 라벨을 단 결과.jsonl> [--accept 0.8 --reject 0.2]
```

- `ANTHROPIC_API_KEY` 가 필요하고 비용이 든다. `ANTHROPIC_BASE_URL`, `JUDGE_MODEL` 은 선택이다
- 질문은 소유자가 쓴 것만 쓴다. 채용자가 보낸 질문은 쓰지 않는다
- 결과 파일에는 답 문장이 들어가므로 커밋하지 않는다
- 기본 임계(0.8/0.2)는 보정 전 값이다. `--agreement` 로 사람 라벨과 맞춰 본 뒤 정한다.
  `--agreement` 는 저장된 확률로 band 를 다시 매기므로 임계를 바꿔 보는 데 판정 호출이 다시 들지 않는다
- 임계는 `0 <= reject < accept <= 1` 인 숫자만 받는다. 어긋나면 API 를 부르기 전에 멈춘다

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
