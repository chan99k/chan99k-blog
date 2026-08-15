import { INTERVIEW_QUESTIONS, type InterviewQuestion } from "@/data/interview-questions";
import { pickQuestion } from "./questions";

/**
 * 현재 띄워진 질문을 담는 모듈 스코프 스토어. useSyncExternalStore용이다.
 *
 * useEffect + setState로 하면 하이드레이션 직후 한 번 더 렌더가 돌고
 * (react-hooks/set-state-in-effect가 잡는다), 서버 스냅샷이라는 개념이 없어
 * "서버에서는 비어 있고 클라이언트에서만 뽑힌다"를 React에 알릴 방법도 없다.
 *
 * getServerSnapshot이 null을 돌려주므로 정적 HTML에는 질문이 박히지 않는다 —
 * output:'export'에서 빌드타임에 질문을 고르면 새로고침해도 안 바뀐다.
 */
let current: InterviewQuestion | null = null;
const listeners = new Set<() => void>();

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * 최초 호출에서 질문을 뽑고 그 뒤로는 같은 참조를 돌려준다.
 * useSyncExternalStore는 변경 통지 전까지 동일 값을 요구하므로 캐시가 필수다.
 */
export function getSnapshot(): InterviewQuestion | null {
  if (current === null) current = pickQuestion(INTERVIEW_QUESTIONS);
  return current;
}

export function getServerSnapshot(): InterviewQuestion | null {
  return null;
}

export function refreshQuestion(): void {
  current = pickQuestion(INTERVIEW_QUESTIONS, current?.id);
  for (const listener of listeners) listener();
}

/** 테스트 전용 — 모듈 스코프 캐시를 비운다. */
export function resetQuestionStore(): void {
  current = null;
}
