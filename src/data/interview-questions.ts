/**
 * 진입 화면에 띄우는 면접 질문 풀.
 *
 * 발행 콘텐츠(content/**)가 아니라 설정이다 — velite 스키마를 타지 않고
 * 빌드타임 정적 데이터로 번들에 실린다. API 호출이 없으므로 비인가 방문자가
 * 새로고침을 아무리 눌러도 비용이 0이다.
 */
export interface InterviewQuestion {
  id: string;
  category: "spring" | "kotlin" | "java" | "infra" | "design";
  text: string;
}

export const INTERVIEW_QUESTIONS: readonly InterviewQuestion[] = [
  {
    id: "tx-requires-new",
    category: "spring",
    text: "@Transactional(REQUIRES_NEW)로 호출한 메서드에서 커넥션이 두 개 잡힙니다. 커넥션 풀 크기가 10일 때 어떤 장애가 날 수 있나요?",
  },
  {
    id: "tx-self-invocation",
    category: "spring",
    text: "같은 클래스 안에서 @Transactional 메서드를 호출했는데 트랜잭션이 걸리지 않았습니다. 원인과 해결책을 설명해 주세요.",
  },
  {
    id: "jpa-n-plus-one",
    category: "spring",
    text: "N+1 문제를 fetch join으로 해결했더니 페이징이 메모리에서 일어났습니다. 왜 그런지, 그리고 어떻게 풀지 말해 주세요.",
  },
  {
    id: "kotlin-null-platform",
    category: "kotlin",
    text: "Kotlin에서 Java 라이브러리를 쓸 때 플랫폼 타입이 왜 위험한가요? 컴파일은 통과하는데 무엇이 뚫리나요?",
  },
  {
    id: "kotlin-data-class-jpa",
    category: "kotlin",
    text: "JPA 엔티티를 data class로 만들면 안 되는 이유를 equals/hashCode와 연관지어 설명해 주세요.",
  },
  {
    id: "kotlin-coroutine-blocking",
    category: "kotlin",
    text: "코루틴 안에서 블로킹 JDBC 호출을 그대로 했습니다. 무엇이 문제이고 어떻게 격리해야 하나요?",
  },
  {
    id: "java-gc-pause",
    category: "java",
    text: "GC 로그에서 Full GC가 반복되는데 힙 사용량은 낮습니다. 무엇을 의심하시겠습니까?",
  },
  {
    id: "java-equals-contract",
    category: "java",
    text: "equals를 재정의하면서 hashCode를 빠뜨리면 HashMap에서 정확히 무슨 일이 벌어지나요?",
  },
  {
    id: "java-immutability",
    category: "java",
    text: "불변 객체가 멀티스레드 환경에서 안전한 이유를 JMM(Java Memory Model)의 final 필드 규칙으로 설명해 주세요.",
  },
  {
    id: "infra-idempotency",
    category: "infra",
    text: "결제 요청이 네트워크 타임아웃으로 재시도됐습니다. 중복 결제를 막는 멱등성 설계를 어떻게 하시겠습니까?",
  },
  {
    id: "infra-cache-stampede",
    category: "infra",
    text: "캐시가 만료되는 순간 DB로 요청이 몰려 장애가 났습니다. 어떤 대응책이 있고 각각의 트레이드오프는 무엇인가요?",
  },
  {
    id: "infra-index-not-used",
    category: "infra",
    text: "인덱스를 걸었는데 실행 계획에서 타지 않습니다. 확인해 볼 원인을 순서대로 말해 주세요.",
  },
  {
    id: "design-layer-boundary",
    category: "design",
    text: "도메인 계층이 인프라를 모르게 하려면 무엇을 뒤집어야 하나요? 그 대가로 무엇을 잃습니까?",
  },
  {
    id: "design-eventual-consistency",
    category: "design",
    text: "주문과 재고를 서로 다른 서비스로 나눴습니다. 재고 차감이 실패했을 때 정합성을 어떻게 맞추시겠습니까?",
  },
  {
    id: "design-test-boundary",
    category: "design",
    text: "무엇을 목킹하고 무엇을 실물로 테스트할지 어떤 기준으로 가르시나요? 그 기준을 어긴 테스트의 증상은 무엇인가요?",
  },
];
