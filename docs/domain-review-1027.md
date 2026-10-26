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
