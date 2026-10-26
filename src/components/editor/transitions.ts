/**
 * 전이 버튼 계산. 허용 여부는 직접 표를 베끼지 않고 도메인의 `nextState`를 그대로
 * 불러 묻는다 - 서버 규칙(workers/interview/src/domain/post/PostLifecycle.ts)이
 * 바뀌면 여기도 같이 바뀐다. command -> event 이름 매핑과 한글 라벨만 이 파일의 몫이다.
 */
import { nextState, type PostEventType, type PostState } from "@interview-domain/post/PostLifecycle";
import type { TransitionCommand } from "@/lib/adminApi";

const COMMAND_EVENT: Record<TransitionCommand, PostEventType> = {
  submit: "submitted",
  return: "returned",
  publish: "published",
  unpublish: "unpublished",
  archive: "archived",
  restore: "restored",
};

export const COMMAND_LABELS: Record<TransitionCommand, string> = {
  submit: "검토 요청",
  return: "되돌리기",
  publish: "발행",
  unpublish: "발행 취소",
  archive: "보관",
  restore: "복구",
};

/** publish처럼 되돌리기 번거로운(발행 상태를 외부에 노출하는) 전이만 확인 단계를 둔다 */
export const CONFIRM_REQUIRED: Partial<Record<TransitionCommand, string>> = {
  publish:
    "이 글을 발행 상태로 바꿉니다. 여기서의 발행은 프론트매터만 바꿀 뿐이고, 실제 배포(wrangler deploy)는 따로 해야 합니다. 계속할까요?",
};

export const STATE_LABELS: Record<PostState, string> = {
  draft: "초안",
  review: "검토 중",
  published: "발행",
  archived: "보관",
};

const COMMAND_ORDER: TransitionCommand[] = [
  "submit",
  "return",
  "publish",
  "unpublish",
  "archive",
  "restore",
];

/** 현재 상태에서 눌러도 되는 명령들. 도메인 표에 없는 칸은 걸러낸다 */
export function allowedTransitions(state: PostState): TransitionCommand[] {
  return COMMAND_ORDER.filter((command) => nextState(state, COMMAND_EVENT[command]) !== null);
}
