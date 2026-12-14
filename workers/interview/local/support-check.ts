/**
 * 인용 지지 검사 하네스(C9K-546). 소유자 질문 세트를 실제 채팅 유스케이스(answerChat)에 넣어 답을 받고,
 * 답의 문장과 인용 문단의 쌍마다 판정기에게 supports / contradicts / unsupported 를 묻는다.
 * 판정 규칙과 구간은 src/domain/chat/SupportCheck.ts 가 정본이다. 이 파일은 파일, 인자, 네트워크만 다룬다.
 *
 * 쓰는 법 (workers/interview 에서, 레포 루트에서 npm run build 로 .velite/public-corpus.json 을 만든 뒤):
 *
 *   ANTHROPIC_API_KEY=... npm run support-check -- --questions <질문 파일> --out <결과 jsonl>
 *   npm run support-check -- --agreement <라벨 채운 jsonl>
 *
 * - 질문 파일: 한 줄에 질문 하나. 빈 줄과 # 으로 시작하는 줄은 건너뛴다. **소유자가 쓴 질문만 넣는다.**
 *   채용자 질문은 넣지 않는다(질문과 답 본문을 저장하지 않는다는 불변 조건). 결과 파일에는 질문과 답 문장이 들어가므로
 *   레포에 커밋하지 않는다
 * - 결과 jsonl: 쌍 하나가 한 줄이다. human 칸을 supports / contradicts / unsupported 로 채운 뒤 --agreement 로 다시 읽으면
 *   소유자 라벨과 판정기의 일치율, 거짓 수락, 자동 판정분 오류율이 나온다. 임계값을 다시 정하는 근거다
 * - 비용: 질문마다 채팅 호출(도구 포함 최대 MAX_TOOL_ROUNDS + 1 번)과 쌍마다 판정 호출 하나. 이 비용은 워커의 월 상한
 *   장부 밖이다(로컬에서 소유자 키로 부른다). 판정 모델은 JUDGE_MODEL 로 바꾼다
 * - 요청 경로 게이트가 아니다. 워커 번들에 들어가지 않는다(local/ 는 src/ 에서 닿지 않는다)
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { ChatModel, PublicCorpus } from "../src/application/ports";
import { answerChat } from "../src/application/usecases/AnswerChat";
import type { ChatAnswer } from "../src/domain/chat/ChatAnswer";
import { BUNDLE_KEY, docKey, parseBundle, parseDoc } from "../src/domain/chat/PublicCorpus";
import {
  DEFAULT_THRESHOLDS,
  JUDGE_INSTRUCTIONS,
  agreement,
  claimsOf,
  isSupportLabel,
  judge,
  parseJudgeReply,
  renderJudgeInput,
  summarize,
  type Claim,
  type ClaimResult,
  type Thresholds,
} from "../src/domain/chat/SupportCheck";
import { claudeChatModel } from "../src/infrastructure/claude/ClaudeChatModel";

const OWNER_KEY = "owner:support-check";
const DEFAULT_JUDGE_MODEL = "claude-haiku-5-5";

/** 질문 파일을 읽는다. 빈 줄과 # 주석은 건너뛴다 */
export function parseQuestions(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== "" && !l.startsWith("#"));
}

/** .velite/public-corpus.json({ entries: [{ key, value }] })을 메모리 자료로 연다. 업로드가 KV 에 쓰는 것과 같은 키다 */
export function memoryCorpus(file: unknown): PublicCorpus {
  const entries = (file as { entries?: unknown })?.entries;
  if (!Array.isArray(entries)) throw new Error("public-corpus.json 모양이 아닙니다. 레포 루트에서 npm run build 를 하세요");
  const byKey = new Map<string, unknown>(entries.map((e: { key: string; value: unknown }) => [e.key, e.value]));
  return {
    bundle: async () => parseBundle(byKey.get(BUNDLE_KEY)),
    doc: async (ref) => parseDoc(byKey.get(docKey(ref))),
  };
}

/**
 * owner 한 명의 메모리 세계에서 채팅 한 턴을 돌린다. owner 는 턴을 세지 않고 기록도 남기지 않는다(AnswerChat 의 owner 경로).
 * 줄(5초 간격)은 owner 도 서므로 매번 새 줄을 준다. 장부는 상한 없이 받는다(로컬 평가는 워커 장부 밖이다)
 */
export async function askOnce(corpus: PublicCorpus, chatModel: ChatModel, question: string): Promise<ChatAnswer | null> {
  let leases = 0;
  const { events } = await answerChat(
    {
      keys: { find: async (k) => (k === OWNER_KEY ? { role: "owner", key: k } : null), save: async () => undefined },
      inviteLinks: {
        find: async () => null,
        countTurn: async () => {
          throw new Error("owner 는 턴을 세지 않는다");
        },
        refundTurn: async () => false,
      },
      budget: { spent: async () => 0, accrue: async () => undefined },
      chatLedger: {
        tryReserve: async () => "local",
        settle: async (_r, cost) => ({ beforeKrw: 0, afterKrw: cost }),
        release: async () => undefined,
      },
      chatGate: {
        acquire: async () => ({ ok: true, lease: `lease-${++leases}`, used: 0 }),
        release: async () => true,
      },
      publicCorpus: corpus,
      chatModel,
      chatRecords: { saveTurn: async () => undefined, saveUnanswered: async () => undefined },
      notifier: { notify: async () => undefined },
    },
    { key: OWNER_KEY, question, history: [], now: new Date() },
  );
  let answer: ChatAnswer | null = null;
  for await (const e of events) if (e.type === "answer") answer = e.answer;
  return answer;
}

/** 판정기 하나. 쌍 하나를 받아 답 글자를 돌려준다. 네트워크는 여기 밖에 둔다 */
export type JudgeCall = (claim: Claim) => Promise<string>;

export interface CheckRow extends ClaimResult {
  question: string;
  sentence: string;
  title: string;
  sectionTitle: string;
  pid: string;
  cited: string;
}

export interface CheckRun {
  rows: CheckRow[];
  answers: { question: string; answered: boolean; uncited: number; results: ClaimResult[] }[];
  /** 답을 받지 못한 질문(오류). 질문 글자는 적지 않고 순번만 적는다 */
  failed: number[];
}

export async function runSupportCheck(input: {
  questions: readonly string[];
  ask: (question: string) => Promise<ChatAnswer | null>;
  judgeCall: JudgeCall;
  thresholds?: Thresholds;
  onProgress?: (done: number, total: number) => void;
  /** 질문이나 판정 호출이 던졌을 때. 오류 문구만 받는다(질문 글자는 넘기지 않는다) */
  onError?: (what: "ask" | "judge", message: string) => void;
}): Promise<CheckRun> {
  const report = (what: "ask" | "judge", e: unknown) => input.onError?.(what, e instanceof Error ? e.message : String(e));
  const rows: CheckRow[] = [];
  const answers: CheckRun["answers"] = [];
  const failed: number[] = [];
  for (const [i, question] of input.questions.entries()) {
    let answer: ChatAnswer | null;
    try {
      answer = await input.ask(question);
    } catch (e) {
      report("ask", e);
      answer = null;
    }
    if (!answer) {
      failed.push(i + 1);
      input.onProgress?.(i + 1, input.questions.length);
      continue;
    }
    const { answered, claims, uncited } = claimsOf(answer);
    const results: ClaimResult[] = [];
    for (const claim of claims) {
      let reply = "";
      try {
        reply = await input.judgeCall(claim);
      } catch (e) {
        report("judge", e);
        reply = "";
      }
      const result = judge(parseJudgeReply(reply), input.thresholds);
      results.push(result);
      rows.push({
        question,
        sentence: claim.sentence,
        title: claim.title,
        sectionTitle: claim.sectionTitle,
        pid: claim.pid,
        cited: claim.cited,
        ...result,
        human: null,
      });
    }
    answers.push({ question, answered, uncited: uncited.length, results });
    input.onProgress?.(i + 1, input.questions.length);
  }
  return { rows, answers, failed };
}

/** 결과 jsonl 을 읽는다. human 칸이 판정 이름이 아니면 라벨 없음으로 본다 */
export function parseRows(text: string): ClaimResult[] {
  return text
    .split(/\r?\n/)
    .filter((l) => l.trim() !== "")
    .map((l) => {
      const r = JSON.parse(l) as ClaimResult;
      return { probs: r.probs, label: r.label, band: r.band, human: isSupportLabel(r.human) ? r.human : null };
    });
}

/** Messages API 를 한 번 부르는 판정기. 스트리밍과 도구가 없다 */
function apiJudge(apiKey: string, model: string, baseUrl?: string): JudgeCall {
  const url = `${(baseUrl || "https://api.anthropic.com").replace(/\/+$/, "")}/v1/messages`;
  return async (claim) => {
    const res = await fetch(url, {
      method: "POST",
      headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model,
        max_tokens: 100,
        system: JUDGE_INSTRUCTIONS,
        messages: [{ role: "user", content: renderJudgeInput(claim) }],
      }),
    });
    if (!res.ok) throw new Error(`판정 호출 실패 (${res.status})`);
    const body = (await res.json()) as { content?: { type: string; text?: string }[] };
    return (body.content ?? []).map((c) => (c.type === "text" ? (c.text ?? "") : "")).join("");
  };
}

/** 임계값 인자를 읽는다. 숫자가 아니거나 0 <= reject < accept <= 1 이 아니면 null (API 를 부르기 전에 거른다) */
export function parseThresholds(accept?: string, reject?: string): Thresholds | null {
  const t = {
    accept: accept === undefined ? DEFAULT_THRESHOLDS.accept : Number(accept),
    reject: reject === undefined ? DEFAULT_THRESHOLDS.reject : Number(reject),
  };
  if (!Number.isFinite(t.accept) || !Number.isFinite(t.reject)) return null;
  if (!(0 <= t.reject && t.reject < t.accept && t.accept <= 1)) return null;
  return t;
}

/** 저장된 확률로 band 를 다시 매긴다. 임계값을 바꿔 보는 데 판정 호출이 다시 필요 없다 */
export function reband(rows: readonly ClaimResult[], t: Thresholds): ClaimResult[] {
  return rows.map((r) => ({ ...judge(r.probs, t), human: r.human }));
}

function argOf(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

const pct = (x: number | null) => (x === null ? "-" : `${(x * 100).toFixed(1)}%`);

async function main() {
  const args = process.argv.slice(2);
  const thresholds = parseThresholds(argOf(args, "--accept"), argOf(args, "--reject"));
  if (!thresholds) {
    console.error("--accept, --reject 는 0 <= reject < accept <= 1 인 숫자여야 합니다");
    process.exit(2);
  }
  const labeled = argOf(args, "--agreement");
  if (labeled) {
    const a = agreement(reband(parseRows(readFileSync(labeled, "utf8")), thresholds));
    console.log(JSON.stringify({ thresholds, ...a, labelAgreement: pct(a.labelAgreement), selectiveRisk: pct(a.selectiveRisk) }, null, 2));
    return;
  }

  const questionsFile = argOf(args, "--questions");
  const out = argOf(args, "--out");
  if (!questionsFile || !out) {
    console.error("사용법: --questions <파일> --out <결과 jsonl> | --agreement <라벨 채운 jsonl>");
    process.exit(2);
  }
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.error("ANTHROPIC_API_KEY 가 필요합니다");
    process.exit(2);
  }
  const repoRoot = join(import.meta.dirname, "..", "..", "..");
  const corpus = memoryCorpus(JSON.parse(readFileSync(join(repoRoot, ".velite", "public-corpus.json"), "utf8")));
  const chatModel = claudeChatModel(apiKey, process.env.ANTHROPIC_BASE_URL);
  const questions = parseQuestions(readFileSync(questionsFile, "utf8"));

  const run = await runSupportCheck({
    questions,
    ask: (q) => askOnce(corpus, chatModel, q),
    judgeCall: apiJudge(apiKey, process.env.JUDGE_MODEL ?? DEFAULT_JUDGE_MODEL, process.env.ANTHROPIC_BASE_URL),
    thresholds,
    onProgress: (done, total) => process.stderr.write(`\r${done}/${total}`),
    onError: (what, message) => process.stderr.write(`\n[${what}] ${message}\n`),
  });
  process.stderr.write("\n");
  writeFileSync(out, run.rows.map((r) => JSON.stringify(r)).join("\n") + (run.rows.length ? "\n" : ""));

  const s = summarize(run.answers);
  console.log(
    JSON.stringify(
      { thresholds, ...s, acceptRate: pct(s.acceptRate), deferRate: pct(s.deferRate), failedQuestions: run.failed },
      null,
      2,
    ),
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
