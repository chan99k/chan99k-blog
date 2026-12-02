import type { SceneSpec } from "@/lib/landing/spec";
import GiftifyArt from "./GiftifyArt";

/**
 * 근거는 깃 이력(PR 162, 201, 305)과 저장소 docs/reports 의 측정 기록이다(C9K-419 2026-12-01 댓글).
 * 숫자는 거기서 옮겼고, 켜고 끈 비교는 한 번씩 잰 값이다. 측정한 날짜는 적지 않는다(결정 9).
 * 기록으로 확인되지 않는 표현은 싣지 않는다. 확인한 것은 PR 162(파일 533개 재구성), PR 201(중복 방지 키를
 * 주문 ID 로), PR 305(주문 취소에서 지갑 복원까지 이벤트 연결, PG 환불 호출은 그 PR 에 없다)까지다.
 */
export const giftify: SceneSpec = {
  slug: "giftify",
  name: "Giftify",
  colors: ["#FF7A59", "#FFC24B"],
  Art: GiftifyArt,
  host: "프로그래머스 데브코스 심화 4기",
  period: "2025.12 ~ 2026.02",
  paragraphs: [
    "비싼 선물은 혼자 부담하기 어렵습니다. 여러 사람이 조금씩 모아 한 사람이 정말 원하는 물건을 선물할 수 있다면 어떨까요? 4명이 팀으로 크라우드펀딩 선물하기 서비스를 만들었습니다.",
    "결제, 지갑, 인증 모듈의 설계와 구현을 맡았습니다.",
  ],
  brags: [
    {
      id: "structure",
      tag: "구조",
      title: "이 프로젝트에 MSA 가 맞을까",
      body: "Spring Modulith 를 제안하고 팀을 설득했습니다. 파일 533개를 재구성했습니다.",
    },
    {
      id: "recording",
      tag: "화면",
      title: "펀딩은 실제 화면에서 어떻게 이어질까",
      body: "소스 코드로 서버를 띄워 녹화한 화면입니다.",
      // 사람이 채울 자리. 녹화 파일을 public/ 에 넣고 src 를 적으면 카드가 나타난다. 지금은 내보내지 않는다
      evidence: { kind: "recording", caption: "Giftify 에서 펀딩이 이어지는 화면 녹화" },
    },
    {
      id: "payment",
      tag: "결제",
      title: "다시 시도해도 결제가 두 번 생기지 않으려면",
      body: "서버가 요청마다 새로 만들던 중복 방지 키를 클라이언트가 보내는 주문 ID 로 바꿨습니다.",
    },
    {
      id: "cancel",
      tag: "취소",
      title: "주문을 취소하면 지갑 잔액은 어떻게 돌아올까",
      body: "주문 취소에서 지갑 잔액 복원까지를 이벤트로 이었습니다.",
      evidence: { kind: "flow", nodes: ["주문 취소 요청", "취소 이벤트", "지갑 잔액 복원"] },
    },
    {
      id: "load",
      tag: "부하",
      title: "사용자가 몰리면 어디에서 먼저 막힐까",
      body: "k6 로 가상 사용자를 단계별로 늘려 한계를 찾았습니다. 120명까지는 응답 시간 p95 가 270ms 였고, 294명에서 2초를 넘겨 테스트가 자동으로 멈췄습니다. 에러는 없었습니다. 먼저 드러난 병목은 DB 커넥션 풀이었고, 커넥션을 기다리는 요청이 22건에서 190건으로 늘었습니다.",
      evidence: {
        kind: "bars",
        rows: [
          { label: "가상 사용자 120명의 p95", value: 13, display: "270ms" },
          { label: "200명의 p95", value: 69, display: "1.39s" },
          { label: "294명의 p95 (자동 중단)", value: 100, display: "2.01s" },
        ],
      },
    },
    {
      id: "memory",
      tag: "메모리",
      title: "JVM 옵션 하나로 메모리를 얼마나 줄일 수 있을까",
      body: "Java 25 의 compact object headers 를 끈 상태와 켠 상태에 같은 부하를 한 번씩 걸어 비교했습니다. 힙 사용량은 259MB 에서 223MB 로 14% 줄었고 가장 긴 GC 멈춤은 91ms 에서 69ms 로 짧아졌습니다. 처리량은 초당 46.6건과 45.4건으로 차이가 거의 없었고, GC 에 쓴 전체 시간은 4.18초에서 4.61초로 오히려 늘었습니다. 클래스 395개의 평균 인스턴스 크기는 29.7B 에서 25.8B 로 줄었습니다.",
      evidence: {
        kind: "bars",
        rows: [
          { label: "힙 사용량, 옵션 끔", value: 100, display: "259MB" },
          { label: "힙 사용량, 옵션 켬", value: 86, display: "223MB" },
          { label: "가장 긴 GC 멈춤, 옵션 끔", value: 100, display: "91ms" },
          { label: "가장 긴 GC 멈춤, 옵션 켬", value: 76, display: "69ms" },
        ],
      },
    },
  ],
};
