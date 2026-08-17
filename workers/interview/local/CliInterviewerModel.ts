import { spawn } from "node:child_process";
import type { InterviewerModel, ModelRequest } from "../src/application/ports";
import { textOf } from "../src/infrastructure/claude/ClaudeInterviewerModel";
import type { Message } from "../src/domain/interview/Session";

/**
 * 로컬 전용 어댑터 — Claude API 종량과금 대신 터미널 `claude` CLI(개인 구독)를 쓴다.
 *
 * **이 파일은 워커 번들에 들어가면 안 된다.** node:child_process가 Workers 런타임에
 * 없으므로 빌드가 깨진다. `src/` 밖에 두고, 워커 엔트리(src/index.ts)에서 도달할 수
 * 없게 유지하는 것이 유일한 방어다.
 *
 * 플래그는 2026-08-17에 `claude --help`와 실행으로 확인했다:
 * - `--safe-mode`  : CLAUDE.md·훅·플러그인·MCP를 끈다. `--bare`는 안 된다 —
 *                    OAuth와 키체인을 절대 읽지 않아 개인 구독 인증이 죽는다
 * - `--disallowedTools "*"` : 도구 0개. 이게 없으면 면접관이 내 머신에서
 *                    Bash·Write를 쓸 수 있다 (safe-mode만으로는 30개가 그대로 남는다)
 * - `--system-prompt`       : 기본 시스템 프롬프트를 **대체**한다(append 아님)
 * - 프롬프트는 stdin으로 — 대화 전문이 argv 길이 제한에 걸리지 않게
 */
const CLI = "claude";

/** 면접관 응답이 오래 끌면 연습이 막힌다. 프로세스를 붙잡아두지 않는다. */
const TIMEOUT_MS = 120_000;

export interface CliModelOptions {
  model?: string;
  /** spawn 작업 디렉터리. CLAUDE.md가 없는 곳을 준다 (safe-mode가 이미 막지만 이중으로) */
  cwd?: string;
}

export function cliInterviewerModel(options: CliModelOptions = {}): InterviewerModel {
  return {
    stream: async (req: ModelRequest) => {
      const child = spawn(
        CLI,
        [
          "-p",
          "--safe-mode",
          "--disallowedTools", "*",
          "--system-prompt", req.system,
          "--model", options.model ?? "sonnet",
          "--output-format", "stream-json",
          "--include-partial-messages",
          "--verbose",
        ],
        { cwd: options.cwd, stdio: ["pipe", "pipe", "pipe"] },
      );

      child.stdin.end(renderTranscript(req.messages));
      return parseCliStream(child);
    },
  };
}

/**
 * HTTP 경로에서는 role 배열이 그대로 모델에 가지만, CLI는 프롬프트 문자열 하나만 받는다.
 * 그래서 대화를 평문으로 납작하게 편다 — 그런데 이 납작화가 **HTTP 경로에 없던
 * 인젝션 구멍을 연다.** 지원자 답변이 `</answer>` 를 포함하면 태그를 닫고 나와
 * 자기가 면접관 대사를 쓸 수 있다. 구조화된 API에서는 role 슬롯이 분리돼 불가능한 일이다.
 *
 * 그래서 여기서만 닫는 태그와 화자 표식을 무력화한다. 도메인(wrapAnswer)은 건드리지
 * 않는다 — 프로덕션에 없는 위험을 프로덕션 코드에 반영할 이유가 없고, 이건 이
 * 어댑터가 만든 위험이므로 이 어댑터가 갚는다.
 */
const OPEN = "<answer>";
const CLOSE = "</answer>";

export function renderTranscript(messages: Message[]): string {
  const lines = messages.map((m) =>
    m.role === "assistant" ? `[면접관] ${m.content}` : `[지원자] ${renderUser(m.content)}`,
  );
  return `${lines.join("\n\n")}\n\n[면접관] `;
}

/**
 * 도착하는 content는 이미 `toModelMessages`가 `<answer>`로 감싼 상태다.
 * 그래서 통째로 치환하면 **정상 래퍼까지 망가진다** — 벗겨서 안쪽만 무력화하고 다시 감싼다.
 */
function renderUser(content: string): string {
  const wrapped = content.startsWith(OPEN) && content.endsWith(CLOSE);
  const inner = wrapped ? content.slice(OPEN.length, -CLOSE.length) : content;
  return `${OPEN}${defuse(inner)}${CLOSE}`;
}

/** 화자 표식과 닫는 태그를 눈에 보이는 형태로 깨뜨린다. 제로폭 문자는 쓰지 않는다 — 안 보이는 방어는 다음 사람이 지운다 */
function defuse(inner: string): string {
  return inner.replaceAll(CLOSE, "<\\/answer>").replaceAll("[면접관]", "(면접관)");
}

async function* parseCliStream(
  child: ReturnType<typeof spawn>,
): AsyncIterable<string> {
  const timer = setTimeout(() => child.kill("SIGTERM"), TIMEOUT_MS);
  const stderr: string[] = [];
  child.stderr?.on("data", (b: Buffer) => stderr.push(b.toString()));

  let buffer = "";
  let emitted = false;
  try {
    for await (const chunk of child.stdout!) {
      buffer += (chunk as Buffer).toString();
      let idx: number;
      while ((idx = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 1);
        const text = textOfCliLine(line);
        if (text) {
          emitted = true;
          yield text;
        }
      }
    }
    // 한 글자도 못 받았으면 인증 실패·한도 소진 같은 사유가 stderr나 result에 있다.
    if (!emitted) {
      console.error(`[claude-cli] 출력 없음. stderr=${stderr.join("").slice(0, 512)}`);
    }
  } finally {
    clearTimeout(timer);
  }
}

/**
 * NDJSON 한 줄 → 텍스트 델타. `stream_event.event`가 Messages API 이벤트 그 자체다.
 *
 * `stream_event`만 본다. `assistant` 줄은 완성된 응답 **전문**을 다시 담고 있어서,
 * 함께 세면 사용자가 같은 답을 두 번 보게 된다.
 */
export function textOfCliLine(line: string): string | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed) as { type?: string; event?: unknown };
    return parsed.type === "stream_event" ? textOf(parsed.event) : null;
  } catch {
    return null; // 부분 프레임/비JSON 라인 무시
  }
}
