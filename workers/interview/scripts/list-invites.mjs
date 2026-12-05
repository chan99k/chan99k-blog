#!/usr/bin/env node
/**
 * 회사별 초대 현황 조회 (읽기 전용). KV 초대 레코드의 발급값(회사, 열람 등급, 발급, 만료)과 손 회수만 보인다.
 *
 * 회수(운영 화면), 쓴 턴 수, 방문 시각, 동의는 C9K-501(ADR-049) 뒤로 초대 링크 상태(InviteState Durable Object)에 있어
 * wrangler kv 로 읽을 수 없다. 그 값은 운영 화면(/write/ops)에서 본다. 예전에 이 표가 세던 COUNTERS 의 turn: 영수증은
 * 더 쓰지 않는다.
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
 * 레코드만으로 아는 상태다. 판정의 SSOT 는 domain/access/UsagePolicy.ts 의 denialOf 이고(회수 -> 만료 -> 소진),
 * 여기서는 레코드에 있는 손 회수(revoked)와 만료만 본다. 운영 화면으로 한 회수와 소진은 이 표에 보이지 않는다.
 * 도메인 함수를 그대로 부르지 않는 이유는 .ts를 Node에서 실행하는 비용이 이 세 줄보다 커서다.
 */
function statusOf(record, now) {
  if (record.revoked) return "손 회수";
  if (Date.parse(record.expiresAt) <= now.getTime()) return "만료됨";
  return "만료 전";
}

// 등급이 없는 기존 레코드나 모르는 값은 포트폴리오로 읽는다(src/domain/access/AccessLevel.ts 의 accessLevelOf 와 같은 규칙)
const levelOf = (record) => (record.accessLevel === "sensitive" ? "민감 자료" : "포트폴리오");

const stamp = (iso) => (iso ? iso.slice(0, 16).replace("T", " ") : "-");

// 한글은 터미널에서 두 칸을 차지한다. padEnd는 코드 유닛을 세므로 표가 어긋난다.
const width = (s) => [...s].reduce((w, ch) => w + (ch.codePointAt(0) > 0x2e80 ? 2 : 1), 0);
const pad = (s, n) => s + " ".repeat(Math.max(0, n - width(s)));

const now = new Date();

const rows = listKeys("KEYS", "invite:")
  .map((key) => {
    const record = getJson("KEYS", key);
    // owner 레코드는 prefix로 이미 걸러지지만, 잘못 들어온 것까지 표에 태우지 않는다.
    if (record.role !== "reviewer") return null;

    const status = statusOf(record, now);

    return {
      company: record.company,
      // 실제 키는 invite:<uuid 36자>다. 전부 찍으면 표가 터미널을 넘으므로 앞자리만 —
      // 회수처럼 전체 키가 필요한 작업은 아래 안내대로 prefix 조회로 되찾는다.
      key: key.replace(/^invite:/, "").slice(0, 8),
      status,
      level: levelOf(record),
      issued: stamp(record.issuedAt).slice(0, 10),
      expires: stamp(record.expiresAt).slice(0, 10),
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
  ["레코드 상태", "status", 12],
  ["열람 등급", "level", 12],
  ["발급", "issued", 12],
  ["만료", "expires", 12],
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

console.log("\n회수(운영 화면), 쓴 턴 수, 방문 시각은 초대 링크 상태(DO)에 있어 여기 보이지 않습니다. 운영 화면(/write/ops)에서 확인하세요.");
console.log(
  `\n전체 키가 필요하면(비상 손 회수 등): npx wrangler kv key list --binding KEYS --prefix invite:<앞8자> ${scope.join(" ")}\n`,
);
