#!/usr/bin/env node
/**
 * 회사별 초대 링크 발급.
 *
 *   TOKEN_SIGNING_SECRET=... node scripts/mint-invite.mjs --company 우아한형제들 [--turns 15] [--days 21] [--access portfolio]
 *
 * --access 는 열람 등급(ADR-049 결정 8)이다. portfolio(포트폴리오, 기본값) 또는 sensitive(민감 자료). 그 밖의 값은 거부한다.
 * 등급은 발급 뒤 바꾸지 않는다. 바꾸려면 새 링크를 발급한다. 값 목록의 SSOT 는 src/domain/access/AccessLevel.ts 의 ACCESS_LEVELS 다.
 *
 * 시크릿은 인자로 받지 않는다 — 셸 히스토리에 남기 때문이다. 환경변수로만 넘긴다.
 * 이 스크립트는 KV에 쓰지 않고 토큰·레코드·실행할 wrangler 명령을 출력만 한다.
 * 쓰기를 사람 손에 남겨 두는 편이, 잘못된 회사 태그로 조용히 발급되는 것보다 낫다.
 */

const DEFAULTS = { turns: 15, days: 21, access: "portfolio" };
// src/domain/access/AccessLevel.ts 의 ACCESS_LEVELS 와 같아야 한다. .ts 를 Node 에서 읽지 않으려고 옮겨 적는다
const ACCESS_LEVELS = ["portfolio", "sensitive"];
const ACCESS_LABELS = { portfolio: "포트폴리오", sensitive: "민감 자료" };

const KNOWN_FLAGS = ["company", "turns", "days", "access"];

/**
 * `--flag 값` 짝만 받는다. 모르는 플래그, `--access=sensitive` 처럼 `=` 를 붙인 꼴, 짝이 없는 값은 거부한다.
 * 조용히 넘기면 오타 하나로 기본값(포트폴리오, 15턴, 21일)의 링크가 발급된다.
 */
function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    const name = flag.startsWith("--") ? flag.slice(2) : null;
    if (name === null || !KNOWN_FLAGS.includes(name)) {
      console.error(`알 수 없는 인자: ${flag} (받는 인자: ${KNOWN_FLAGS.map((f) => `--${f} <값>`).join(", ")})`);
      process.exit(1);
    }
    if (Object.hasOwn(out, name)) {
      console.error(`--${name} 를 두 번 줬습니다.`);
      process.exit(1);
    }
    out[name] = argv[i + 1];
  }
  return out;
}

function b64url(bytes) {
  return Buffer.from(bytes).toString("base64url");
}

async function sign(key, secret, ttlSec) {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  const payload = `${b64url(new TextEncoder().encode(key))}.${exp}`;
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(payload));
  return `${payload}.${b64url(new Uint8Array(sig))}`;
}

const args = parseArgs(process.argv.slice(2));
const secret = process.env.TOKEN_SIGNING_SECRET;

if (!secret) {
  console.error("TOKEN_SIGNING_SECRET 환경변수가 필요합니다.");
  process.exit(1);
}
if (!args.company) {
  console.error("--company <회사명> 이 필요합니다.");
  process.exit(1);
}

const turns = Number(args.turns ?? DEFAULTS.turns);
const days = Number(args.days ?? DEFAULTS.days);
if (!Number.isInteger(turns) || turns <= 0 || !Number.isInteger(days) || days <= 0) {
  console.error("--turns, --days 는 양의 정수여야 합니다.");
  process.exit(1);
}

// 플래그만 있고 값이 없으면 기본값으로 넘기지 않고 거부한다(민감 자료를 주려다 포트폴리오로 조용히 발급되지 않게)
const access = Object.hasOwn(args, "access") ? args.access : DEFAULTS.access;
if (!ACCESS_LEVELS.includes(access)) {
  console.error(`--access 는 ${ACCESS_LEVELS.join(", ")} 가운데 하나여야 합니다.`);
  process.exit(1);
}

const now = new Date();
const expiresAt = new Date(now.getTime() + days * 86400_000).toISOString();
// 키에 난수를 넣어, 같은 회사에 재발급해도 이전 링크와 집계가 섞이지 않게 한다.
const key = `invite:${crypto.randomUUID()}`;

const record = {
  role: "reviewer",
  key,
  company: args.company,
  totalLimit: turns,
  expiresAt,
  issuedAt: now.toISOString(),
  accessLevel: access,
};

const token = await sign(key, secret, days * 86400);

console.log(`\n회사       : ${args.company}`);
console.log(`총 턴      : ${turns}`);
console.log(`만료       : ${expiresAt} (${days}일)`);
console.log(`열람 등급  : ${ACCESS_LABELS[access]} (${access})`);
console.log(`\n이력서에 넣을 링크:`);
console.log(`  https://blog.chan99k.dev/?invite=${token}`);
console.log(`\nKV 레코드 등록 명령:`);
// 초대 레코드는 만료 90일 뒤에 KV 가 지운다(ADR-045 결정 4). 워커가 레코드를 다시 쓸 때도 같은 기한을 건다
// (src/infrastructure/kv/KvKeyStore.ts, 계산의 SSOT 는 src/domain/chat/Retention.ts 의 inviteRecordRetainUntil).
const RETENTION_DAYS = 90;
const expiration = Math.floor((Date.parse(expiresAt) + RETENTION_DAYS * 86400_000) / 1000);
console.log(
  `  npx wrangler kv key put -c wrangler.deploy.toml --binding KEYS --expiration ${expiration} '${key}' '${JSON.stringify(record)}'\n`,
);
