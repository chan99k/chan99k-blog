import type { ModelVerdict, SelfReport } from "./StuckRecord";

export interface ParsedReply {
  /** 꼬리를 뗀, 화면에 보일 텍스트 */
  visible: string;
  /** 꼬리에 적힌 turn. 참고용이며 KV 키에는 서버 값을 쓴다 */
  turn: number | null;
  selfReport: SelfReport | null;
  modelVerdict: ModelVerdict | null;
  modelReason: string | null;
  done: boolean;
}

// 꼬리는 응답 맨 끝에만 온다. 태그 사이 공백과 줄바꿈은 허용하고,
// enum 밖의 값이나 본문 중간의 꼬리는 매치되지 않아 "꼬리 없음"이 된다.
const TAIL =
  /<self turn="(\d+)">(stuck|answered)<\/self>\s*<verdict turn="\d+">(sufficient|insufficient|wrong)<\/verdict>\s*(?:<reason>([\s\S]*?)<\/reason>)?\s*(<done\s*\/>)?\s*$/;

/**
 * 모델 응답에서 판정 꼬리를 분리한다. 형식이 어긋나면 전부 null로 돌려주고 절대 던지지 않는다
 * 기록은 null 판정으로라도 남기는 게 기록이 없는 것보다 낫다 (Edge Case E6).
 */
export function parseVerdictTail(full: string): ParsedReply {
  const m = TAIL.exec(full);
  if (!m) {
    return {
      visible: full,
      turn: null,
      selfReport: null,
      modelVerdict: null,
      modelReason: null,
      done: false,
    };
  }
  return {
    visible: full.slice(0, m.index).trimEnd(),
    turn: Number(m[1]),
    selfReport: m[2] as SelfReport,
    modelVerdict: m[3] as ModelVerdict,
    modelReason: m[4] ?? null,
    done: m[5] !== undefined,
  };
}

const TAIL_START = "<self";

/**
 * 스트리밍 중 지금까지 받은 텍스트에서 "내보내도 안전한" 끝 위치.
 * 꼬리는 항상 `<self`로 시작하므로 그 앞까지만 내보내고, 끝이 `<`, `<s`처럼
 * `<self`의 앞머리일 수 있으면 그 몇 글자만 붙잡아 둔다. 화면이 늦어지는 양은 최대 4글자다.
 * 꼬리가 깨져 있었다면 스트림이 끝난 뒤 parseVerdictTail의 visible이 나머지를 내보낸다.
 */
export function safeVisibleEnd(full: string): number {
  const at = full.indexOf(TAIL_START);
  if (at >= 0) return at;
  for (let n = Math.min(TAIL_START.length - 1, full.length); n > 0; n--) {
    if (full.endsWith(TAIL_START.slice(0, n))) return full.length - n;
  }
  return full.length;
}
