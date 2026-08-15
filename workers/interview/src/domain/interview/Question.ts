/**
 * 면접 질문 도메인. 질문이 무엇이고 어떻게 고르는지는 서버가 정한다.
 *
 * 진입 화면(블로그 루트)도 이 모듈을 빌드타임에 import해 번들에 싣는다 —
 * 새로고침마다 질문을 받아오면 그때마다 워커 요청이 발생하므로, 브라우저에는
 * 사본을 주고 왕복을 0으로 만든다.
 *
 * 그 사본은 **표시 전용**이다. 답변을 보낼 때 클라이언트는 질문 텍스트가 아니라
 * id만 보내고, 서버가 여기서 텍스트를 다시 확정해 대화 이력에 심는다. 그래서
 * 사본이 낡거나 조작돼도 면접관이 보는 질문은 언제나 이 파일의 것이다 —
 * 클라이언트가 보낸 문자열을 assistant 메시지로 쓰면 Prompt.ts의 <answer>
 * 방어가 닿지 않는 자리에 임의 텍스트를 넣을 수 있게 된다.
 */
export type QuestionCategory = "spring" | "kotlin" | "java" | "infra" | "design";

export interface InterviewQuestion {
  id: string;
  category: QuestionCategory;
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

/**
 * 풀에서 질문 하나를 고른다.
 *
 * `excludeId`가 주어지면 그 질문은 후보에서 뺀다 — 새로고침 버튼을 눌렀는데
 * 같은 질문이 다시 나오면 버튼이 고장 난 것처럼 보이기 때문이다. 후보가 전부
 * 걸러지는 경우(풀 크기 1)에는 원래 풀로 되돌아간다.
 *
 * `random`을 주입받는 이유는 테스트 때문이다. Math.random을 직접 부르면
 * "제외가 실제로 동작하는가"를 확률에 기대서 확인할 수밖에 없다.
 */
export function pickQuestion(
  pool: readonly InterviewQuestion[],
  excludeId?: string,
  random: () => number = Math.random,
): InterviewQuestion | null {
  if (pool.length === 0) return null;

  const filtered = pool.filter((q) => q.id !== excludeId);
  const candidates = filtered.length > 0 ? filtered : pool;

  // random()이 1.0을 반환해도 범위를 벗어나지 않게 클램프한다.
  const index = Math.min(Math.floor(random() * candidates.length), candidates.length - 1);
  return candidates[index];
}

export function findQuestion(id: string | undefined): InterviewQuestion | null {
  if (!id) return null;
  return INTERVIEW_QUESTIONS.find((q) => q.id === id) ?? null;
}

/**
 * 세션 시작 시 첫 질문을 확정한다.
 *
 * 모르는 id를 거부하지 않고 서버가 하나 골라 대체하는 이유: 클라이언트 사본이
 * 배포 시차로 낡을 수 있는데(정적 자산은 브라우저에 캐시된다), 그때 면접을
 * 시작조차 못 하게 하는 건 과한 처벌이다. 어느 경로로 오든 결과는 항상
 * 이 파일 안의 질문이므로 안전성은 그대로다.
 */
export function resolveSeedQuestion(
  id: string | undefined,
  random: () => number = Math.random,
): InterviewQuestion | null {
  return findQuestion(id) ?? pickQuestion(INTERVIEW_QUESTIONS, undefined, random);
}
