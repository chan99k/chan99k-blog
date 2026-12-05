/**
 * 플랫폼 바인딩. Cloudflare 타입을 끌고 오므로 infrastructure·interfaces 계층에서만
 * 참조한다 — domain·application은 이 파일을 import하지 않는다(ESLint로 강제).
 */
export interface Env {
  KEYS: KVNamespace;
  SESSIONS: KVNamespace;
  COUNTERS: KVNamespace;
  CORPUS: KVNamespace;
  /**
   * 오늘의 질문과 막힘 기록, 그리고 끝난 면접의 세션 기록(원문, 리포트 포함).
   * 만료 없는 영구 기록이다(P2, ADR-045 결정 10). 소유자만 읽는다
   */
  DRILLS: KVNamespace;
  TOKEN_SIGNING_SECRET: string;
  ANTHROPIC_API_KEY: string;
  /**
   * Claude API 오리진 재지정. 비우면 api.anthropic.com 직접 호출.
   * AI Gateway 경유 시 `https://gateway.ai.cloudflare.com/v1/<account>/<gateway>/anthropic`.
   */
  ANTHROPIC_BASE_URL?: string;
  /** Cloudflare Access 팀 도메인 (예: chan99k.cloudflareaccess.com) */
  ACCESS_TEAM_DOMAIN: string;
  /** /admin 애플리케이션의 Access AUD 태그 */
  ACCESS_AUD: string;
  /** 이 주소로 Access를 통과한 사람만 owner가 된다 */
  OWNER_EMAIL: string;
  /**
   * 모델 호출의 egress colo를 고정하는 릴레이(ADR-042). 없으면 전역 fetch로 떨어져
   * 워커 colo에서 그대로 나간다 — 단위 테스트가 그 경로다.
   */
  EGRESS?: DurableObjectNamespace;
  /**
   * 초대 채팅의 기능 플래그. "true" 일 때만 자유 질문과 동의 경로가 열린다. 기본은 꺼짐(화면이 나오기 전, 2026-12-04 소유자 결정).
   * 켜는 방법은 ops.md
   */
  CHAT_ENABLED?: string;
  /** 초대 링크마다의 상태(줄: 처리 중 1건, 5초 간격, 쓴 턴 수. 방문, 동의, 회수 필드). PR #44 리뷰 H1, C9K-492. 예전 이름 CHAT_GATE */
  INVITE_STATE?: DurableObjectNamespace<import("./infrastructure/chat/ChatDurableObjects").InviteState>;
  /** 채팅 몫의 월 장부(전역 하나) */
  CHAT_BUDGET?: DurableObjectNamespace<import("./infrastructure/chat/ChatDurableObjects").ChatBudget>;
  /** 오늘의 질문 알림을 보낼 Slack webhook. 시크릿이며 로그에 남기지 않는다 */
  SLACK_DRILL_WEBHOOK_URL?: string;
  ASSETS: Fetcher; // 블로그 정적 산출물 서빙
}
