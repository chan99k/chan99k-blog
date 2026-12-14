import { randomBytes } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { connect } from "node:net";
import type { Duplex } from "node:stream";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { createApp, guardThrownValues } from "../src/interfaces/http/app";
import type { Container } from "../src/interfaces/http/container";
import { sessionCookie } from "../src/interfaces/http/cookie";
import { safeReturnPath } from "../src/interfaces/http/return-to";
import { sign } from "../src/infrastructure/crypto/token";
import { memoryCandidateStore } from "../src/infrastructure/memory/MemoryCandidateStore";
import { memorySessionRecordStore } from "../src/infrastructure/memory/MemorySessionRecordStore";
import type { Env } from "../src/types";
import { cliInterviewerModel } from "./CliInterviewerModel";
import {
  denyingAccessVerifier,
  denyingInviteReader,
  fileExpressionStore,
  fileFaqDraftStore,
  fileCorpusReader,
  filePostStore,
  jsonlPostEventLog,
  localKeyStore,
  memorySessionStore,
  OWNER_KEY,
  unsupportedDrillSelector,
  unsupportedDrillStore,
  unsupportedInviteLinks,
  unsupportedNotifier,
  zeroBudgetLedger,
} from "./adapters";

/**
 * 로컬 연습 서버 — 개인 구독으로 면접을 돌린다. 프로덕션과 다른 것은 어댑터뿐이고,
 * 도메인·유스케이스·라우트는 워커와 같은 코드를 쓴다.
 *
 * **이 서버는 프로덕션 보증이 아니다.** KV가 메모리로, Claude HTTP가 서브프로세스로,
 * Access가 거부 스텁으로 바뀌어 있다. 배포 전 검증은 반드시 `wrangler dev`로 한다.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 8788);
const NEXT_DEV = process.env.NEXT_DEV_ORIGIN ?? "http://127.0.0.1:3000";

// 프로세스마다 새로 만든다. 로컬 쿠키는 이 프로세스보다 오래 살 이유가 없고,
// 프로덕션 시크릿을 로컬에 끌어올 이유는 더더욱 없다.
const SESSION_SECRET = randomBytes(32).toString("base64");

const container: Container = {
  keys: localKeyStore(),
  sessions: memorySessionStore(),
  budget: zeroBudgetLedger(),
  corpus: fileCorpusReader(path.join(HERE, "..", "..", "..")),
  model: cliInterviewerModel({ model: process.env.CLAUDE_MODEL, cwd: HERE }),
  access: denyingAccessVerifier,
  invites: denyingInviteReader,
  drills: unsupportedDrillStore,
  // 세션 저장소와 같이 프로세스 메모리다. 서버를 끄면 기록도 사라진다
  records: memorySessionRecordStore(),
  candidates: memoryCandidateStore(),
  selector: unsupportedDrillSelector,
  notifier: unsupportedNotifier,
  inviteLinks: unsupportedInviteLinks,
  // 저작 어드민(owner 전용). 워커 컨테이너(containerFor)는 이 둘을 두지 않는다 -
  // 그래서 routes/posts.ts가 프로덕션에서는 항상 404다.
  posts: filePostStore(path.join(HERE, "..", "..", "..")),
  postEvents: jsonlPostEventLog(path.join(HERE, "..", "..", "..")),
  // 승인한 표현 파일(C9K-467). posts 와 같이 워커 컨테이너는 두지 않아 프로덕션에서는 승인 취소 경로가 404 다
  expressions: fileExpressionStore(path.join(HERE, "..", "..", "..")),
  // 승인한 표현을 FAQ 로 올릴 때 새 FAQ 파일을 만든다(C9K-436). expressions 와 같이 워커 컨테이너는 두지 않는다
  faqDrafts: fileFaqDraftStore(path.join(HERE, "..", "..", "..")),
};

const env = {
  TOKEN_SIGNING_SECRET: SESSION_SECRET,
  OWNER_EMAIL: "local@localhost",
} as unknown as Env;

const inner = createApp({
  resolve: () => container,
  // 정적 자산은 Next dev가 들고 있다. 프록시해서 **오리진 하나**를 유지한다 —
  // 쿠키가 SameSite=Strict라 오리진이 갈리면 면접 API에 실리지 않는다.
  fallback: async (c) => {
    const target = new URL(c.req.path + (new URL(c.req.url).search || ""), NEXT_DEV);
    try {
      const res = await fetch(target, { headers: c.req.raw.headers });
      // Node fetch는 gzip 본문을 자동으로 풀어 준다. 원래 헤더를 그대로 넘기면 평문에
      // content-encoding: gzip이 붙어 브라우저가 ERR_CONTENT_DECODING_FAILED로 멈춘다.
      const headers = new Headers(res.headers);
      headers.delete("content-encoding");
      headers.delete("content-length");
      return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
    } catch {
      return c.text(`Next dev 서버(${NEXT_DEV})가 떠 있지 않습니다. 다른 탭에서 npm run dev`, 502);
    }
  },
});

const app = new Hono();

/**
 * owner 진입. 프로덕션의 `/admin`은 Cloudflare Access가 앞을 막지만 로컬엔 Access가 없다.
 * 그래서 같은 경로를 **먼저** 잡아 쿠키만 발급한다 — inner의 `/admin`(Access 검증)에
 * 도달하지 않는다. 이 라우트가 로컬 서버에만 존재하는 것이 owner 전용을 보장한다.
 */
app.get("/admin", async (c) => {
  const token = await sign(OWNER_KEY, SESSION_SECRET, 86400);
  c.header("Set-Cookie", sessionCookie(token, 86400).replace("; Secure", ""));
  // 프로덕션의 /admin 과 같은 규칙으로 돌아간다. next 가 없으면 면접 화면으로 보낸다
  const next = c.req.query("next");
  return c.redirect(next ? safeReturnPath(next) : "/interview", 302);
});

app.route("/", inner);

// env를 명시적으로 넘긴다. Workers는 런타임이 바인딩을 주지만 Node에는 그런 것이 없어,
// 넘기지 않으면 c.env가 비고 TOKEN_SIGNING_SECRET이 빈 문자열이 된다(HMAC이 즉시 실패).
const server = serve({ fetch: guardThrownValues((req: Request) => app.fetch(req, env)), port: PORT, hostname: "127.0.0.1" }, () => {
  console.log(`로컬 면접 서버: http://127.0.0.1:${PORT}/admin  (여기로 먼저 들어가 쿠키를 받는다)`);
  console.log(`정적 화면은 ${NEXT_DEV} 로 프록시합니다 — 다른 탭에서 npm run dev 를 띄워두세요.`);
});

/**
 * Next dev 의 HMR WebSocket(/_next/webpack-hmr)도 넘긴다. fetch 프록시는 Upgrade 를 못 넘기는데,
 * Next 16 dev 는 이 소켓이 붙지 않으면 하이드레이션까지 멈춰 화면이 클릭에 반응하지 않는다.
 * 요청 줄과 헤더를 그대로 Next dev 로 다시 써 보내고 이후 바이트는 양쪽으로 흘린다.
 */
server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
  if (!req.url?.startsWith("/_next/")) {
    socket.destroy();
    return;
  }
  const target = new URL(NEXT_DEV);
  const upstream = connect(Number(target.port || 80), target.hostname, () => {
    const lines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      const name = req.rawHeaders[i];
      const value = name.toLowerCase() === "host" ? target.host : req.rawHeaders[i + 1];
      lines.push(`${name}: ${value}`);
    }
    upstream.write(lines.join("\r\n") + "\r\n\r\n");
    if (head.length > 0) upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });
  upstream.on("error", () => socket.destroy());
  socket.on("error", () => upstream.destroy());
});
