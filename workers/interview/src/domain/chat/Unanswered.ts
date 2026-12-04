/**
 * 답하지 못한 질문(ADR-045 결정 4). 방문자가 쓴 글자가 서버에 남는 유일한 길이다.
 * 누가 물었는지 떼고 문장과 주 단위 날짜(ISO 주)만 500자까지 남긴다. 전화번호나 이메일 모양이 있으면 아예 남기지 않는다.
 * 날짜를 주 단위로 낮춘 이유는 Retention.ts 의 isoWeekOf 에 있다.
 */
import { MAX_QUESTION_CHARS } from "./ChatLimits";

export const MAX_UNANSWERED_CHARS = 500;

// 이메일: 골뱅이 앞뒤에 글자가 있고 뒤에 점이 있는 것. 엄밀한 검사가 아니라 "그런 모양"을 넓게 잡는다
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
// 전화번호: 숫자 9자리 이상이 구분자(공백, 하이픈, 점, 괄호)로 이어진 것. +82 같은 국가 번호를 포함한다
const PHONE = /(?:\+?\d[\s\-.()]*){9,}/;
// 전각 골뱅이와 "골뱅이", "at" 우회 표기
const EMAIL_EVASION = /[＠]|\(at\)|\[at\]|골뱅이/i;

/** 남겨도 되는가. 연락처 모양이 있으면 false */
export function looksPersonal(text: string): boolean {
  return EMAIL.test(text) || PHONE.test(text) || EMAIL_EVASION.test(text);
}

export interface UnansweredQuestion {
  /** ISO 주(서울). 예: 2026-W49. 일 단위 날짜와 초대 링크는 담지 않는다 */
  week: string;
  text: string;
}

/**
 * 저장할 기록을 만든다. 남기면 안 되는 질문이면 null.
 * 줄바꿈과 연속 공백은 한 칸으로 줄인다(문장만 남긴다). 질문 상한이 500자라 자를 일은 보통 없지만 지킨다.
 */
export function toUnansweredRecord(question: string, week: string): UnansweredQuestion | null {
  const text = [...question.replace(/\s+/g, " ").trim()]
    .slice(0, Math.min(MAX_UNANSWERED_CHARS, MAX_QUESTION_CHARS))
    .join("");
  if (text === "" || looksPersonal(text)) return null;
  return { week, text };
}
