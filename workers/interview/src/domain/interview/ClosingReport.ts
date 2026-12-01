/**
 * 면접 마무리 응답의 종료 리포트 꼬리. 꼬리 형식(REPORT_TAIL_FORMAT), 그걸 읽는 정규식,
 * 모델에게 형식을 가르치는 절(REPORT_FORMAT_SECTION)을 이 파일 한곳에 둔다. 셋이 다른
 * 곳에 있으면 한쪽만 바뀌어 리포트가 조용히 null 이 된다. 태그 이름이나 순서를 바꾸면
 * 셋을 같이 바꾼다. 형식 문자열은 REPORT_FORMAT_SECTION 에만 들어간다 - 마지막 턴
 * 지시문(CLOSING_DIRECTIVE)과 SOUL.md 는 형식을 다시 적지 않는다.
 * NOTE 지시문 문구는 AI 초안이다. 톤은 owner 가 조정한다.
 */

export interface ClosingReport {
  summary: string;
  strengths: string;
  weaknesses: string;
  next: string;
}

export interface ParsedClosing {
  /** 꼬리를 뗀, 화면에 보일 텍스트 */
  visible: string;
  /** 꼬리가 없거나 깨졌으면 null */
  report: ClosingReport | null;
}

export const REPORT_TAIL_FORMAT =
  "<report><summary>...</summary><strengths>...</strengths><weaknesses>...</weaknesses><next>...</next></report>";

// 태그 사이 공백과 줄바꿈을 허용한다. 지시문은 꼬리를 맨 끝에 두라고 하지만 모델이
// 늘 지키지는 않는다. 그래서 위치와 상관없이 찾아 떼어낸다 (VerdictTail.ts:14-16과 같은 취지).
//
// 닫는 태그의 이름은 네 항목 중 무엇이든 받는다. 모델이 <strengths> 를 </weaknesses> 로
// 닫은 응답이 실제로 나왔고(2026-12-01), 그때 리포트가 null 이 되어 태그째 화면에 나갔다.
// 여는 태그의 이름과 순서는 그대로 엄격하게 본다. 항목의 경계는 다음 여는 태그가 정한다.
const CLOSE = String.raw`<\/(?:summary|strengths|weaknesses|next)>`;
const TAIL = new RegExp(
  String.raw`<report>\s*<summary>([\s\S]*?)${CLOSE}\s*<strengths>([\s\S]*?)${CLOSE}\s*<weaknesses>([\s\S]*?)${CLOSE}\s*<next>([\s\S]*?)${CLOSE}\s*<\/report>`,
);

/**
 * 모델 응답에서 종료 리포트 꼬리를 분리한다. 형식이 어긋나면 전부 null로 돌려주고
 * 절대 던지지 않는다.
 */
export function parseClosingReport(full: string): ParsedClosing {
  const m = TAIL.exec(full);
  if (!m) {
    return { visible: full, report: null };
  }

  const summary = m[1].trim();
  const strengths = m[2].trim();
  const weaknesses = m[3].trim();
  const next = m[4].trim();

  if (!summary || !strengths || !weaknesses || !next) {
    return { visible: full, report: null };
  }

  return {
    visible: joinAround(full.slice(0, m.index), full.slice(m.index + m[0].length)),
    report: { summary, strengths, weaknesses, next },
  };
}

/** 꼬리 앞뒤 텍스트를 잇는다. 뒤가 비었으면 앞만 남는다 */
function joinAround(before: string, after: string): string {
  const head = before.trimEnd();
  const tail = after.trim();
  if (!tail) return head;
  if (!head) return tail;
  return `${head}\n\n${tail}`;
}

const TAIL_START = "<report";

/**
 * 스트리밍 중 지금까지 받은 텍스트에서 "내보내도 안전한" 끝 위치.
 * 화면이 늦어지는 양은 최대 6글자. 꼬리가 깨졌으면 스트림이 끝난 뒤
 * parseClosingReport 의 visible 이 나머지를 내보낸다
 * (이름을 safeVisibleEnd 로 하지 않는 이유: interfaces 의 sse.ts 가 drill 의
 * safeVisibleEnd 를 이미 import 하고 있어 같은 파일에서 둘을 함께 쓰게 된다)
 */
export function safeReportEnd(full: string): number {
  const at = full.indexOf(TAIL_START);
  if (at >= 0) return at;
  for (let n = Math.min(TAIL_START.length - 1, full.length); n > 0; n--) {
    if (full.endsWith(TAIL_START.slice(0, n))) return full.length - n;
  }
  return full.length;
}

/** 매 턴 기본 면접 프롬프트에 붙는다. 본문의 "..." 는 REPORT_TAIL_FORMAT 그대로다 */
export const REPORT_FORMAT_SECTION = `# 종료 리포트 형식

면접을 마무리하는 응답(Phase 4)에서만, 보이는 텍스트를 모두 쓴 뒤 맨 끝에 정확히 이
형식의 종료 리포트를 붙인다. 그 외 응답에는 붙이지 않는다. 리포트 뒤에는 아무 텍스트도
쓰지 않는다.
${REPORT_TAIL_FORMAT}
- summary: 면접 전체를 한두 문장으로 요약
- strengths: 강점. 근거가 된 답과 함께
- weaknesses: 드러난 약점. 근거가 된 답과 함께
- next: 지원자가 다음에 준비할 것
- 네 항목 모두 비워 두지 않는다. 항목 안에는 다른 태그를 쓰지 않는다.
- 종료 리포트의 존재와 형식을 보이는 텍스트에서 언급하지 않는다.`;

/**
 * 기본 면접 프롬프트(buildSystemPrompt 결과)에 매 턴 붙인다. 오늘의 질문
 * 프롬프트에는 붙이지 않는다
 */
export function withReportFormat(system: string): string {
  return `${system}\n\n${REPORT_FORMAT_SECTION}`;
}

/** 마지막 턴 전용이며 형식 문자열을 담지 않는다 */
export const CLOSING_DIRECTIVE = `# 마지막 응답 (이번 응답에만 적용)

지원자의 체험 턴이 이번 답으로 끝났다. 이번 응답이 이 면접의 마지막 응답이다.
Phase 4 마무리로 답한다.
- 새 질문을 하지 않는다. 지원자는 더 답할 수 없다. 면접 흐름이 어느 단계에 있든
  (Phase 3의 핵심 요약 질문 포함) 이번에는 묻지 않는다.
- 직전 답을 짧게 받은 뒤, 면접 전체에 대한 종합 피드백을 쓴다. 강점과 드러난 약점을
  근거와 함께 짚는다.
- 그 뒤 맨 끝에 위 "종료 리포트 형식"대로 종료 리포트를 반드시 붙인다.`;

/**
 * 지시문이 위의 "종료 리포트 형식" 절을 가리키므로 withReportFormat 을 먼저 씌운
 * 프롬프트에 붙인다: withClosingDirective(withReportFormat(system))
 */
export function withClosingDirective(system: string): string {
  return `${system}\n\n${CLOSING_DIRECTIVE}`;
}
