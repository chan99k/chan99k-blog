import { CorruptRecordError } from "../../errors";
import { failureKind } from "./record-log";

/**
 * 처리되지 않은 오류(onError 까지 올라온 것)의 로그 한 줄.
 *
 * 오류의 문구와 스택은 싣지 않는다. 저장소의 오류 문구에 키가 섞이면 키의 주체
 * (owner:{이메일})가 로그에 남고, 스택의 첫 줄도 문구다. 가리는 방식은 인코딩이나
 * 대소문자가 다른 모양을 놓친다. 기록 실패 로그(record-log.ts)와 같은 방식으로,
 * 정해진 모양을 통과한 낱말만 남긴다.
 *
 * 남기는 것:
 * - kind: 오류의 name. 영문자와 숫자 40자까지만 받고 아니면 other (failureKind)
 * - class: 고정된 분류. 손상된 기록이면 corrupt, 그 밖은 unexpected
 * - method, route: 어느 요청에서 났는지. route 는 요청 주소가 아니라 등록된 경로의 틀
 *   (예: /api/admin/interview/history/:sessionId)이라 세션 id 나 질의 문자열이 들어가지 않는다.
 *   그래도 정해진 모양이 아니면 other 로 적는다
 *
 * NOTE 문구를 빼면 원인을 좁히는 힘이 줄어든다. 어느 경로에서 어떤 종류가 났는지까지는
 * 남으니, 그 경로를 wrangler dev 로 재현해 문구를 본다.
 *
 * Workers KV 가 던지는 오류 문구에는 키 이름이 들어가지 않는 것으로 보인다(workerd 의
 * src/workerd/api/kv.c++ 기준: "KV GET failed: 500 ..." 꼴, 키 길이 초과는 바이트 수만 싣는다).
 * 문서로는 확인하지 못했고, 다른 어댑터나 앞으로의 코드가 키를 문구에 넣을 수 있어 그와
 * 상관없이 문구를 싣지 않는다.
 */
const METHOD = /^[A-Z]{1,10}$/;
const ROUTE = /^\/[A-Za-z0-9/:_*.-]{0,119}$/;

export function unhandledClass(err: unknown): "corrupt" | "unexpected" {
  return err instanceof CorruptRecordError ? "corrupt" : "unexpected";
}

export function unhandledLine(err: unknown, at: { method: string; route: string }): string {
  const method = METHOD.test(at.method) ? at.method : "other";
  const route = ROUTE.test(at.route) ? at.route : "other";
  return `[unhandled] kind=${failureKind(err)} class=${unhandledClass(err)} method=${method} route=${route}`;
}

export function logUnhandled(err: unknown, at: { method: string; route: string }): void {
  console.error(unhandledLine(err, at));
}
