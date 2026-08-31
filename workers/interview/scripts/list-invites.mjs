#!/usr/bin/env node
/**
 * 회사별 초대 현황 조회 (읽기 전용).
 *
 *   node scripts/list-invites.mjs            # 로컬 KV (wrangler dev 시뮬레이터)
 *   node scripts/list-invites.mjs --remote   # 실 KV (7단계 프로비저닝 이후)
 *
 * 출력에 초대 토큰은 절대 나오지 않는다 — KV 레코드에 토큰이 없기 때문이다.
 * 서명은 발급(mint-invite.mjs) 시점에만 만들어지고 저장되지 않는다. 이 성질에
 * 기대고 있으므로, 레코드에 토큰을 넣는 변경이 생기면 여기도 함께 봐야 한다.
 *
 * 회사명이 그대로 찍히므로 로컬 확인용이다. 출력을 커밋·PR에 붙이지 않는다.
 */

import { execFileSync } from "node:child_process";

const CWD = new URL("..", import.meta.url).pathname;
// wrangler 3의 kv 명령은 원격이 기본이고 `--local`이 옵트인이다(`--remote`는 v4 플래그).
// 원격일 때는 TF가 생성한 wrangler.deploy.toml을 명시해야 한다 — 기본 wrangler.toml의
// KV ID는 placeholder여서, 붙이지 않으면 엉뚱한 네임스페이스를 조회하고 빈 결과를 낸다.
const remote = process.argv.includes("--remote");
const scope = remote ? ["-c", "wrangler.deploy.toml"] : ["--local"];

function kv(args) {
  // 배너·경고는 stderr로 나가므로 stdout은 순수 데이터다.
  return execFileSync("npx", ["wrangler", "kv", ...args, ...scope], {
    cwd: CWD,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
}

const listKeys = (binding, prefix) =>
  JSON.parse(kv(["key", "list", "--binding", binding, "--prefix", prefix])).map((k) => k.name);

const getJson = (binding, key) =>
  JSON.parse(kv(["key", "get", key, "--binding", binding, "--text"]));


/**
 * 판정 순서는 domain/access/UsagePolicy.ts의 decideUsage와 같다 (회수 → 만료 → 활성).
 * SSOT는 그쪽이다 — 규칙이 바뀌면 저기를 고치고 여기를 따라 고친다.
 * 도메인 함수를 그대로 부르지 않는 이유는 .ts를 Node에서 실행하는 비용이 이 세 줄보다 커서다.
 */
function statusOf(record, now) {
  if (record.revoked) return "회수됨";
  if (Date.parse(record.expiresAt) <= now.getTime()) return "만료됨";
  return "활성";
}

/**
 * 사용턴은 카운터가 소유하는데, 카운터 TTL이 만료 하루 뒤로 잡혀 있다
 * (infrastructure/kv/counters.ts의 ttlUntil). 그래서 만료된 초대는 시간이 지나면
 * 집계가 증발한다 — 이때 0으로 찍으면 "한 턴도 안 썼다"와 구별되지 않는다.
 * 0과 모름을 같은 칸에 넣지 않는 것이 이 함수의 존재 이유다.
 */
function usedTurns(record, counter, status) {
  if (counter !== null) return `${counter}/${record.totalLimit}`;
  if (status === "만료됨") return "집계 소실";
  return `0/${record.totalLimit}`;
}

const stamp = (iso) => (iso ? iso.slice(0, 16).replace("T", " ") : "-");

// 한글은 터미널에서 두 칸을 차지한다. padEnd는 코드 유닛을 세므로 표가 어긋난다.
const width = (s) => [...s].reduce((w, ch) => w + (ch.codePointAt(0) > 0x2e80 ? 2 : 1), 0);
const pad = (s, n) => s + " ".repeat(Math.max(0, n - width(s)));

const now = new Date();

/**
 * 사용턴 집계. 워커는 턴마다 `turn:<초대키>:<uuid>` 키를 하나씩 쌓는다
 * (SSOT는 src/infrastructure/kv/counters.ts). 값을 1씩 올리면 KV의 낡은 읽기 때문에
 * 동시 요청이 서로를 덮어써 집계가 사라지기 때문이다 — 2026-08-31 실측에서
 * 병렬 20턴이 1로 기록됐다. 여기서도 값을 읽지 말고 키를 세야 한다.
 */
const turnCounts = new Map();
for (const name of listKeys("COUNTERS", "turn:invite:")) {
  // turn:invite:<uuid>:<uuid> → invite:<uuid>
  const inviteKey = name.slice("turn:".length).split(":").slice(0, 2).join(":");
  turnCounts.set(inviteKey, (turnCounts.get(inviteKey) ?? 0) + 1);
}

const rows = listKeys("KEYS", "invite:")
  .map((key) => {
    const record = getJson("KEYS", key);
    // owner 레코드는 prefix로 이미 걸러지지만, 잘못 들어온 것까지 표에 태우지 않는다.
    if (record.role !== "reviewer") return null;

    const counter = turnCounts.has(key) ? turnCounts.get(key) : null;
    const status = statusOf(record, now);

    return {
      company: record.company,
      // 실제 키는 invite:<uuid 36자>다. 전부 찍으면 표가 터미널을 넘으므로 앞자리만 —
      // 회수처럼 전체 키가 필요한 작업은 아래 안내대로 prefix 조회로 되찾는다.
      key: key.replace(/^invite:/, "").slice(0, 8),
      status,
      used: usedTurns(record, counter, status),
      issued: stamp(record.issuedAt).slice(0, 10),
      first: stamp(record.firstSeenAt),
      last: stamp(record.lastSeenAt),
    };
  })
  .filter(Boolean)
  .sort((a, b) => a.company.localeCompare(b.company, "ko") || a.issued.localeCompare(b.issued));

if (rows.length === 0) {
  console.log(`\n초대 레코드가 없습니다 (${remote ? "원격" : "로컬"} KV).\n`);
  process.exit(0);
}

const COLS = [
  ["회사", "company", 18],
  ["키", "key", 10],
  ["상태", "status", 8],
  ["사용턴", "used", 10],
  ["발급", "issued", 12],
  ["첫 방문", "first", 18],
  ["마지막 방문", "last", 18],
];

console.log(`\n초대 현황 — ${remote ? "원격" : "로컬"} KV, ${rows.length}건\n`);
console.log(COLS.map(([label, , w]) => pad(label, w)).join(""));
console.log("-".repeat(COLS.reduce((sum, [, , w]) => sum + w, 0)));

let previous = null;
for (const row of rows) {
  // 같은 회사에 재발급하면 키가 여러 개 생긴다(mint-invite.mjs가 키에 난수를 붙인다).
  // 회사명을 첫 행에만 찍어 한 회사의 링크들이 한 덩어리로 보이게 한다.
  const company = row.company === previous ? "" : row.company;
  previous = row.company;
  console.log(COLS.map(([, field, w]) => pad(field === "company" ? company : row[field], w)).join(""));
}

const lost = rows.filter((r) => r.used === "집계 소실").length;
if (lost > 0) {
  console.log(`\n주의: ${lost}건은 만료 후 카운터가 증발해 사용턴을 알 수 없습니다.`);
}
console.log(
  `\n전체 키가 필요하면(회수 등): npx wrangler kv key list --binding KEYS --prefix invite:<앞8자> ${scope.join(" ")}\n`,
);
