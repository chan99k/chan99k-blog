#!/usr/bin/env node
/**
 * 저작 어드민 데모 런처. 세 프로세스를 한 번에 띄우고 접두사를 붙여 출력을 한 터미널로
 * 모은다 — velite dev(워치 모드로 content/ 변화를 .velite/에 반영), next dev(화면),
 * 로컬 면접/어드민 서버(workers/interview/local/server.ts, :8788, next dev를 프록시해
 * 오리진 하나를 유지한다). Ctrl+C로 이 스크립트가 띄운 것만 함께 멈춘다.
 *
 * next dev는 같은 프로젝트 디렉터리에서 두 번째 인스턴스를 거절한다 — 포트가 아니라
 * `.next/dev/`의 PID 잠금으로 판단해서, 다른 세션의 next dev가 3000이 아닌 다른 포트에
 * 떠 있어도(포트 충돌로 옆으로 밀렸을 때) 거절 메시지를 낸다. 그래서 포트를 먼저
 * 추측하지 않고, next dev를 일단 띄워 본 뒤 그 출력(`- Local: http://localhost:PORT`)에서
 * 실제 포트를 읽는다 — 새로 뜬 경우든 "이미 떠 있다"며 기존 인스턴스의 포트를 알려주는
 * 경우든 같은 줄 모양이라 한 가지 파서로 충분하다. 이 스크립트가 새로 띄우지 못한
 * next dev는 Ctrl+C에서도 건드리지 않는다(이미 종료돼 있거나 남의 프로세스다).
 */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(HERE, "..");
const DEFAULT_NEXT_PORT = 3000;
const LOCAL_SERVER_ORIGIN = "http://127.0.0.1:8788";
const NEXT_PORT_TIMEOUT_MS = 15000;

const COLORS = { velite: "\x1b[36m", next: "\x1b[35m", local: "\x1b[33m", launcher: "\x1b[90m" };
const RESET = "\x1b[0m";

function log(name, line) {
  const color = COLORS[name] ?? "";
  process.stdout.write(`${color}[${name}]${RESET} ${line}\n`);
}

/** 줄 단위로 끊어 접두사를 붙인다 — 청크가 줄 중간에서 잘려도 깨지지 않는다 */
function pipeWithPrefix(stream, name) {
  let buffer = "";
  stream.on("data", (chunk) => {
    buffer += chunk.toString("utf8");
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) if (line.length > 0) log(name, line);
  });
}

const children = [];

function startProcess(name, command, args, options = {}) {
  const child = spawn(command, args, {
    cwd: REPO_ROOT,
    shell: process.platform === "win32",
    ...options,
  });
  children.push({ name, child });
  pipeWithPrefix(child.stdout, name);
  pipeWithPrefix(child.stderr, name);
  child.on("exit", (code, signal) => {
    log(name, `종료됨 (code=${code ?? "null"}, signal=${signal ?? "null"})`);
  });
  return child;
}

/**
 * next dev의 출력에서 실제로 뜬(혹은 이미 떠 있던) 포트를 읽는다. 새로 뜨면
 * "- Local:         http://localhost:3000", 충돌로 거절되면
 * "- Local:        http://localhost:3100\n- PID: ..." 모양이라 둘 다 같은 정규식으로 잡힌다.
 * 시간 안에 못 찾으면 null — 기본 포트로 폴백한다.
 */
function watchForNextPort(child, timeoutMs) {
  return new Promise((resolve) => {
    let resolved = false;
    const finish = (port) => {
      if (resolved) return;
      resolved = true;
      resolve(port);
    };
    const onData = (chunk) => {
      const match = chunk.toString("utf8").match(/localhost:(\d+)/);
      if (match) finish(Number(match[1]));
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.on("exit", () => finish(null));
    setTimeout(() => finish(null), timeoutMs);
  });
}

function shutdown() {
  log("launcher", "종료 중 — 이 스크립트가 띄운 프로세스만 멈춥니다");
  for (const { name, child } of children) {
    if (!child.killed && child.exitCode === null) {
      log("launcher", `${name} 종료 신호 전송`);
      child.kill("SIGINT");
    }
  }
  // 자식들이 정리할 시간을 준다
  setTimeout(() => process.exit(0), 1500);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

async function main() {
  log("launcher", "velite dev (watch) 시작");
  startProcess("velite", "npx", ["velite", "dev"]);

  log("launcher", "next dev 시작 (이미 떠 있으면 그 인스턴스를 재사용합니다)");
  const nextChild = startProcess("next", "npx", ["next", "dev"]);
  const detectedPort = await watchForNextPort(nextChild, NEXT_PORT_TIMEOUT_MS);
  const nextPort = detectedPort ?? DEFAULT_NEXT_PORT;

  if (detectedPort === null) {
    log("launcher", `next dev 포트를 확인하지 못했습니다 — 기본값 ${DEFAULT_NEXT_PORT}으로 진행합니다.`);
  } else if (nextChild.exitCode !== null) {
    log("launcher", `다른 세션의 next dev(:${nextPort})를 재사용합니다. 새로 띄우지 않았습니다.`);
  } else {
    log("launcher", `next dev가 :${nextPort}에서 떴습니다.`);
  }

  log("launcher", "로컬 어드민/면접 서버 시작 (workers/interview)");
  startProcess("local", "npm", ["run", "local"], {
    cwd: path.join(REPO_ROOT, "workers", "interview"),
    env: { ...process.env, NEXT_DEV_ORIGIN: `http://127.0.0.1:${nextPort}` },
  });

  log("launcher", `준비되면 ${LOCAL_SERVER_ORIGIN}/admin 을 열어 owner 쿠키를 받은 뒤 /write 로 이동하세요.`);
}

main();
