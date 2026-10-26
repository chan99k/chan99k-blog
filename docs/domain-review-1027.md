# 저작 어드민 포스트 생애주기 - 도메인 리뷰 (2026-10-27)

대상 파일: `workers/interview/src/domain/post/PostLifecycle.ts`

## 상태 4종, 이벤트 8종

상태: draft / review / published / archived

이벤트: created, edited, submitted, returned, published, unpublished, archived, restored

## 전이표

```
            created   edited   submitted   returned   published   unpublished   archived   restored
  draft        -       draft     review        -           -            -        archived      -
  review       -       review      -         draft       published      -        archived      -
  published    -      published    -            -           -          draft      archived      -
  archived     -         -         -            -           -            -           -        draft
```

created는 상태가 없을 때(replay가 빈 상태에서 시작할 때)만 쓰는 특수 이벤트라
표에는 없다. edited는 draft/review/published 세 상태 모두에서 자기 자신으로
돌아온다(수정은 단계를 바꾸지 않는다).

## append-only로 둔 이유

상태를 별도 필드로 저장하면 "frontmatter.status"와 "실제 단계" 두 값이 어긋날 수
있다. 이벤트 로그 하나만 두고 상태는 항상 replay()로 다시 계산하면, 어긋남 자체가
생길 수 없다. 이미 적힌 이벤트를 고치거나 지우는 함수는 이 파일에 없다 - "왜 지금
이 상태인지"의 역사를 보존하는 것이 이벤트 로그를 두는 목적이라, 지우는 길을
열어 두면 그 목적이 무너진다.

## velite frontmatter 매핑

velite는 draft/published 둘만 안다. published만 published로, 나머지 세 상태는
전부 draft로 적는다(`frontmatterStatus`). review 단계가 velite 눈에는 draft로
보인다는 뜻이고, 실제 단계는 이벤트 로그가 SSOT로 따로 들고 있다.

## decide와 replay의 차이

decide(current, command)는 던지지 않고 `{ok, events}` 또는 `{ok:false, error}`를
돌려준다 - 잘못된 명령은 애초에 "이벤트가 아닌 것"으로 처리한다. replay(events)는
이미 저장된 이벤트 열이 상태 기계와 맞지 않을 때만 던진다 - 그건 저장소가 깨진
데이터를 들고 있다는 뜻이라 조용히 넘기지 않는다.

## 하지 않은 것

- 동시수정(버전) 충돌 검사: version 필드는 두었지만 소비하는 곳이 없다
- UI/화면 쪽 어드민 (요청 범위 밖, 백엔드/도메인만)
- 이벤트에 actor 종류 확장(지금은 owner 하나뿐)

# 면접 세션 생애주기 - 도메인 리뷰 (2026-10-27)

대상 파일: `workers/interview/src/domain/interview/SessionLifecycle.ts`,
`workers/interview/src/domain/interview/Session.ts`

PostLifecycle과 같은 모양으로 짰다 - 상태 별도 필드 대신 append-only 이벤트
로그를 두고, 상태는 항상 replay()로 다시 접어 구한다.

## 상태 4종, 이벤트 6종

상태: open / replying / ended / expired

- open: 다음 답을 기다리는 중 (세션 시작 직후, 또는 직전 턴이 끝난 뒤)
- replying: 사용자가 답을 보냈고 모델 응답이 아직 끝나지 않은 상태
- ended: 끝난 세션 (owner가 닫았거나 reviewer 턴 소진)
- expired: TTL이 지난 세션

이벤트: started, answered, replied, failed, exhausted, expired

## 전이표

```
             started   answered   replied   failed   exhausted   expired
  open          -        replying     -        -        ended       expired
  replying      -           -       open      open         -           -
  ended         -           -         -        -           -           -
  expired       -           -         -        -           -           -
```

started는 상태가 없을 때(replay가 빈 상태에서 시작할 때)만 쓰는 특수 이벤트라
표에는 없다. turnCount(= turns)는 replied 이벤트 개수와 항상 같다 - 이 불변식은
도메인 테스트(`test/session-domain.test.ts`)가 지킨다.

answered -> failed -> open 경로가 ADR-041(실패한 턴은 환불하고 브라우저가
재시도한다)을 상태 기계로 옮긴 것이다: 모델 호출이 실패하면 턴을 센 적 없는
것처럼 open으로 되돌아가고, turns는 오르지 않는다.

## KV 호환 규칙

`events` 필드는 옵셔널이다. 이 기능을 넣기 전에 저장된 세션은 `events`가
아예 없다. `Session.ts`의 `replaySession()`이 이 구분을 담당한다:

- `events`가 없거나 빈 배열이면: 이력을 지어내지 않고 **open 상태 + 기존
  turnCount**로 재구성한다
- `events`가 있으면: `SessionLifecycle.replay()`로 그대로 접는다

`SessionLifecycle.replay()` 자체는 이 호환 규칙을 모른다 - 저장된 이벤트
열이 상태 기계와 안 맞으면 (호환 규칙과 무관하게) 던진다. 호환은 레코드
형태에 대한 것이라 Session.ts 쪽 책임이다.

## 무엇이 걸려 있고, 무엇이 안 걸려 있나

**걸려 있음**:
- `newSession()`이 `started` 이벤트를 심는다
- `withUserMessage()`가 `answered`를, `withAssistantMessage()`가 `replied`를
  append한다 (turnCount 증가와 같은 자리). 둘 다 `at`을 호출부(AnswerTurn의
  `input.now`)에서 받는다 - 도메인 함수가 직접 `Date.now()`를 읽지 않는다
- 외부 HTTP 동작은 바뀌지 않았다: 같은 응답, 같은 헤더(`x-turns-remaining`
  포함), 같은 상태코드. 성공한 턴 하나당 session.save() 호출 횟수도 그대로다
  (events가 같은 save에 함께 실린다)

**안 걸려 있음 (TODO)**:
- `failed` 이벤트는 어디서도 append되지 않는다. 환불은 오늘
  `workers/interview/src/interfaces/http/rate-limit.ts`의 `c.error` 분기에서
  `usage.release()`만으로 일어나고, 이 미들웨어는 세션을 읽거나 쓰지 않는다
  (sessionId도 모른다). 지금 AnswerTurn.ts는 성공한 턴만 session.save()를
  부르므로, 실패 시 세션에 쓰여지는 것 자체가 없다 - `asked`(answered가 실린
  중간 세션)도 저장되지 않는다. `failed`를 실제로 걸려면 이 미들웨어(또는
  AnswerTurn)에 SessionStore 의존성을 새로 넣어야 하는데, 이는 "턴 환불"이라는
  작은 책임에 세션 IO를 얹는 구조 변경이고 최근 저장 경합 수정(7c0d671) 직후라
  작게 끝나지 않는다. 그래서 이번 변경에서는 TODO로만 남긴다
- `exhausted`/`expired`는 상태표와 replay()에만 존재한다. ConsumeTurnAllowance/
  UsagePolicy의 소진 판정과 KV TTL 만료는 지금도 각자 자리에서 일어나고,
  Session 이벤트 로그와는 연결돼 있지 않다
- owner가 세션을 명시적으로 닫는 커맨드/이벤트는 없다 - `ended`라는 이름은
  미래의 그 경로까지 포함하는 의미로 붙였을 뿐, 지금은 `exhausted`를 거쳐야만
  `ended`에 닿는다
