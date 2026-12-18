/**
 * 인용 지지 검사(C9K-546). 답의 문장이 인용한 문단에 실제로 기대는지 판정기에게 묻고, 3층 판정(C9K-55, C9K-63)의
 * 두 임계값으로 자동 수락, 자동 기각, 보류(사람에게)로 가른다.
 *
 * 1층은 이미 있다. 발급하지 않은 별칭은 Citation.ts 가 버리고, 인용 문단에 없는 숫자는 NumberCheck.ts 가 표시한다.
 * 이 파일은 그 뒤의 2층이다. "있는 문단을 붙였지만 그 문단이 그 말을 하지 않는" 경우를 잰다.
 *
 * 요청 경로에서 쓰지 않는다. 소유자가 자기 질문 세트로 돌리는 오프라인 평가(local/support-check.ts)만 쓴다.
 * 동기 게이트로 올릴지는 그 결과를 보고 정한다. 판정기는 모델을 모른다. 프롬프트와 답 해석, 구간 가르기만 한다.
 *
 * 판정기의 확률은 교정 전 값이다. 모델이 말로 낸 확률은 순서만 뜻이 있다(Guo 외 2017). 그래서 임계값은 v0 이고,
 * 소유자 라벨(agreement)로 다시 정한다. 정할 때까지 수치를 "확률"로 읽지 않는다.
 */
import type { AnswerInline, ChatSource } from "./Citation";
import type { ChatAnswer } from "./ChatAnswer";

export const SUPPORT_LABELS = ["supports", "contradicts", "unsupported"] as const;
export type SupportLabel = (typeof SUPPORT_LABELS)[number];

export type SupportProbs = Record<SupportLabel, number>;

/** 3층 판정의 세 행동. accept 와 reject 는 사람 없이 끝나고 defer 는 사람에게 간다 */
export type Band = "accept" | "reject" | "defer";

export interface Thresholds {
  /** supports 확률이 이 값 이상이면 자동 수락 */
  accept: number;
  /** supports 확률이 이 값 이하이면 자동 기각 */
  reject: number;
}

/**
 * v0 임계값. 교정 전이다. accept 0.8 은 TypeSafe 인용 검사 쿡북의 확신도 문턱을 옮긴 것이고, reject 는 그와 대칭이다.
 * bitz 의 0.17/0.63(C9K-55)은 옮기지 않는다. 그 값은 영어 코드 명세에서 나왔고 판정기도 다르다
 */
export const DEFAULT_THRESHOLDS: Thresholds = { accept: 0.8, reject: 0.2 };

/** 판정할 한 쌍. 답의 문장 하나와 그 문장이 인용한 출처 하나다. 문장이 두 출처를 인용하면 쌍이 둘이다 */
export interface Claim {
  sentence: string;
  /** 답 안의 출처 번호 */
  n: number;
  title: string;
  sectionTitle: string;
  pid: string;
  /** 인용한 문단의 글자. 섹션에서 찾지 못하면 빈 문자열이다 */
  cited: string;
  /** 인용한 문단이 든 섹션의 문단들. 인용 문단의 앞뒤 맥락을 판정기에게 함께 보인다 */
  context: { id: string; text: string }[];
}

export interface AnswerClaims {
  answered: boolean;
  claims: Claim[];
  /** 인용이 하나도 붙지 않은 문장. 판정하지 않고 센다 */
  uncited: string[];
}

const SENTENCE_END = /(?<=[.!?。])\s+|\n+/;

/** 답 블록 하나를 문장으로 자른다. 인용 표시는 그 표시가 나온 자리의 문장에 붙는다("…썼다 [1]." 의 [1] 은 그 문장 것) */
function sentencesOf(block: AnswerInline[]): { text: string; cites: number[] }[] {
  const out: { text: string; cites: number[] }[] = [];
  let current = { text: "", cites: [] as number[] };
  const flush = () => {
    const text = current.text.replace(/\s+/g, " ").replace(/ ([.!?。,])/g, "$1").trim();
    if (text !== "" || current.cites.length > 0) {
      // 마침표만 남은 조각에 인용이 붙었으면 앞 문장 것이다
      if (/^[.!?。]*$/.test(text) && out.length > 0) {
        const prev = out[out.length - 1];
        prev.cites.push(...current.cites);
        prev.text += text;
      } else {
        out.push({ text, cites: current.cites });
      }
    }
    current = { text: "", cites: [] };
  };
  for (const inline of block) {
    if (inline.t === "cite") {
      if (!current.cites.includes(inline.n)) current.cites.push(inline.n);
      continue;
    }
    // 앞 조각이 마침표로 끝났고 이 조각이 빈칸으로 시작하면(사이에 인용 표시가 있었다) 문장이 거기서 끝났다
    if (/[.!?。]$/.test(current.text) && /^\s/.test(inline.v)) flush();
    const pieces = inline.v.split(SENTENCE_END);
    pieces.forEach((piece, i) => {
      if (i > 0) flush();
      current.text += piece;
    });
  }
  flush();
  return out.filter((s) => s.text !== "");
}

/** 조립된 답에서 판정할 쌍을 뽑는다. 답하지 못한 답은 쌍이 없다 */
export function claimsOf(answer: ChatAnswer): AnswerClaims {
  if (!answer.answered) return { answered: false, claims: [], uncited: [] };
  const sources = new Map<number, ChatSource>();
  for (const part of answer.parts) if (part.kind === "sources") for (const s of part.sources) sources.set(s.n, s);
  const claims: Claim[] = [];
  const uncited: string[] = [];
  for (const part of answer.parts) {
    if (part.kind !== "text") continue;
    for (const block of part.blocks) {
      for (const sentence of sentencesOf(block)) {
        const cited = sentence.cites.flatMap((n) => {
          const s = sources.get(n);
          return s ? [s] : [];
        });
        if (cited.length === 0) {
          uncited.push(sentence.text);
          continue;
        }
        for (const s of cited) {
          claims.push({
            sentence: sentence.text,
            n: s.n,
            title: s.title,
            sectionTitle: s.sectionTitle,
            pid: s.pid,
            cited: s.paragraphs.find((p) => p.id === s.pid)?.text ?? "",
            context: s.paragraphs,
          });
        }
      }
    }
  }
  return { answered: true, claims, uncited };
}

export const JUDGE_INSTRUCTIONS = `너는 인용 검사기다. 문장 하나와 그 문장이 인용한 문단 하나를 받는다.
인용한 문단(그리고 같은 섹션의 앞뒤 문단)이 그 문장을 어떻게 대하는지 셋 가운데 하나로 판정한다.

- supports: 문단이 문장의 내용을 그대로 말하거나 바로 따라 나온다
- contradicts: 문단이 문장과 반대되는 말을 한다
- unsupported: 문단이 그 문장에 대해 말하지 않는다. 주제가 비슷해도 문장의 주장을 담고 있지 않으면 여기다

문장에 문단에 없는 구체적 사실(이름, 수치, 원인, 결과)이 하나라도 더 들어 있으면 supports 가 아니다.
세 판정에 각각의 확률을 매겨 합이 1 이 되게 하고, 다른 말 없이 JSON 한 줄만 낸다.
예: {"supports":0.7,"contradicts":0.05,"unsupported":0.25}`;

/** 판정기에게 보낼 사용자 메시지. 인용 문단은 섹션 안에서 표시해 맥락과 구분한다 */
export function renderJudgeInput(claim: Claim): string {
  const context = claim.context
    .map((p) => (p.id === claim.pid ? `>>> ${p.text} <<< (인용한 문단)` : p.text))
    .join("\n\n");
  return [
    `<sentence>${claim.sentence}</sentence>`,
    `<source title="${claim.title}" section="${claim.sectionTitle}">`,
    context || `>>> ${claim.cited} <<< (인용한 문단)`,
    `</source>`,
  ].join("\n");
}

/** 판정기의 답을 읽는다. JSON 이 없거나 값이 틀리면 null(판정 실패로 센다). 합이 1 이 아니면 맞춘다 */
export function parseJudgeReply(text: string): SupportProbs | null {
  const match = text.match(/\{[^{}]*\}/);
  if (!match) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(match[0]);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object") return null;
  const values = SUPPORT_LABELS.map((l) => (raw as Record<string, unknown>)[l]);
  if (!values.every((v) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1)) return null;
  const sum = (values as number[]).reduce((a, b) => a + b, 0);
  if (sum <= 0) return null;
  return Object.fromEntries(SUPPORT_LABELS.map((l, i) => [l, (values[i] as number) / sum])) as SupportProbs;
}

/** 가장 높은 판정. 같으면 SUPPORT_LABELS 순서에서 뒤의 것(supports 를 쉽게 주지 않는 쪽)이다 */
export function topLabel(probs: SupportProbs): SupportLabel {
  return SUPPORT_LABELS.reduce((best, l) => (probs[l] >= probs[best] ? l : best), SUPPORT_LABELS[0]);
}

export function bandOf(probs: SupportProbs, t: Thresholds = DEFAULT_THRESHOLDS): Band {
  if (t.reject >= t.accept) throw new Error("reject 임계값은 accept 임계값보다 작아야 한다");
  if (probs.supports >= t.accept) return "accept";
  if (probs.supports <= t.reject) return "reject";
  return "defer";
}

/** 한 쌍의 판정 결과. probs 가 null 이면 판정기 답을 읽지 못했다(사람에게 보낸다) */
export interface ClaimResult {
  probs: SupportProbs | null;
  label: SupportLabel | null;
  band: Band;
  /** 소유자 라벨. 라벨 파일을 채울 때 적는다 */
  human?: SupportLabel | null;
}

export function judge(probs: SupportProbs | null, t: Thresholds = DEFAULT_THRESHOLDS): ClaimResult {
  if (!probs) return { probs: null, label: null, band: "defer" };
  return { probs, label: topLabel(probs), band: bandOf(probs, t) };
}

export interface SupportSummary {
  questions: number;
  unanswered: number;
  claims: number;
  accepted: number;
  rejected: number;
  deferred: number;
  /** 판정기가 contradicts 를 가장 높게 본 쌍 */
  contradicts: number;
  /** 판정기 답을 읽지 못한 쌍 */
  unreadable: number;
  uncitedSentences: number;
  /** 자동 수락 비율(분모 claims). 쌍이 없으면 null */
  acceptRate: number | null;
  /** 보류 비율 = 사람에게 가는 양(분모 claims). 쌍이 없으면 null */
  deferRate: number | null;
}

const ratio = (a: number, b: number) => (b === 0 ? null : a / b);

export function summarize(
  answers: readonly { answered: boolean; uncited: number; results: readonly ClaimResult[] }[],
): SupportSummary {
  const results = answers.flatMap((a) => a.results);
  const count = (f: (r: ClaimResult) => boolean) => results.filter(f).length;
  const accepted = count((r) => r.band === "accept");
  const deferred = count((r) => r.band === "defer");
  return {
    questions: answers.length,
    unanswered: answers.filter((a) => !a.answered).length,
    claims: results.length,
    accepted,
    rejected: count((r) => r.band === "reject"),
    deferred,
    contradicts: count((r) => r.label === "contradicts"),
    unreadable: count((r) => r.probs === null),
    uncitedSentences: answers.reduce((a, b) => a + b.uncited, 0),
    acceptRate: ratio(accepted, results.length),
    deferRate: ratio(deferred, results.length),
  };
}

export interface Agreement {
  /** 소유자 라벨이 있는 쌍 */
  labeled: number;
  /** 판정기 최고 판정이 소유자 라벨과 같은 쌍 */
  sameLabel: number;
  /** 자동 수락했는데 소유자가 supports 가 아니라고 본 쌍(거짓 수락) */
  falseAccept: number;
  /** 자동 기각했는데 소유자가 supports 로 본 쌍(거짓 기각) */
  falseReject: number;
  /** 자동 판정한(보류가 아닌) 쌍 */
  automatic: number;
  labelAgreement: number | null;
  /** 자동 판정분의 오류율(selective risk). 분모는 자동 판정한 라벨 쌍이다 */
  selectiveRisk: number | null;
}

/** 소유자 라벨과 판정기를 맞춘다. 임계값을 다시 정하는 근거다 */
export function agreement(results: readonly ClaimResult[]): Agreement {
  const labeled = results.filter((r): r is ClaimResult & { human: SupportLabel } => !!r.human);
  const sameLabel = labeled.filter((r) => r.label === r.human).length;
  const falseAccept = labeled.filter((r) => r.band === "accept" && r.human !== "supports").length;
  const falseReject = labeled.filter((r) => r.band === "reject" && r.human === "supports").length;
  const automatic = labeled.filter((r) => r.band !== "defer").length;
  return {
    labeled: labeled.length,
    sameLabel,
    falseAccept,
    falseReject,
    automatic,
    labelAgreement: ratio(sameLabel, labeled.length),
    selectiveRisk: ratio(falseAccept + falseReject, automatic),
  };
}

export const isSupportLabel = (x: unknown): x is SupportLabel => (SUPPORT_LABELS as readonly unknown[]).includes(x);
