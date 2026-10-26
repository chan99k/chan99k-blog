#!/usr/bin/env node
/**
 * 구볼트 블로그 글감을 content/posts 로 옮긴다 (1회성 이관).
 *
 * 형식만 바꾼다. 본문 문장은 고치지 않는다.
 * - frontmatter 를 velite 스키마(title, summary, publishedAt, category, tags, status)로 다시 쓴다
 * - 제목과 같은 첫 H1 은 frontmatter title 과 겹치므로 뺀다
 * - Obsidian 위키링크 [[a|b]] 는 표시 텍스트 b 로, [[a]] 는 a 로 바꾼다
 * - status 는 항상 draft. 운영 발행은 사람이 한다
 *
 * 사용: node scripts/import-vault-notes.mjs [--dry-run]
 */
import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";

const VAULT = "/Users/chan99/chan99k-workspace/chan99k's vault/01-Projects/blog";
const OUT = path.resolve("content/posts");
const DRY = process.argv.includes("--dry-run");

/**
 * 원본 파일 -> [slug, category, project]. 분류는 사람이 읽고 정한 표다(키워드 추측 아님).
 * project 는 content/projects 의 slug. 없으면 null.
 */
const MAP = {
  "260227-BLOG-01-modular-monolith-architecture-decision.md": ["modular-monolith-architecture-decision", "architecture", "giftify"],
  "260227-BLOG-02-modular-monolith-design-principles.md": ["modular-monolith-design-principles", "architecture", "giftify"],
  "260227-BLOG-03-modular-monolith-adr.md": ["modular-monolith-adr", "architecture", "giftify"],
  "260227-BLOG-04-payment-idempotency-key-strategy.md": ["payment-idempotency-key-strategy", "payment", "giftify"],
  "260227-BLOG-05-aes-gcm-encryption-spring-security.md": ["aes-gcm-encryption-spring-security", "security", "giftify"],
  "260227-BLOG-06-wallet-payment-system-design.md": ["wallet-payment-system-design", "payment", "giftify"],
  "260227-BLOG-07-project-architecture-strategy.md": ["project-architecture-strategy", "architecture", "giftify"],
  "260227-BLOG-08-ddd-architecture-design-giftify.md": ["ddd-architecture-design-giftify", "architecture", "giftify"],
  "260227-BLOG-09-modular-monolith-decision-record.md": ["modular-monolith-decision-record", "architecture", "giftify"],
  "260227-BLOG-10-spring-modulith-event-pitfalls.md": ["spring-modulith-event-pitfalls", "spring", "giftify"],
  "260227-BLOG-11-modulith-transaction-propagation-trap.md": ["modulith-transaction-propagation-trap", "spring", "giftify"],
  "260227-BLOG-12-payment-refund-architecture.md": ["payment-refund-architecture", "payment", "giftify"],
  "260227-BLOG-13-payment-system-comprehensive-wiki.md": ["payment-system-comprehensive-wiki", "payment", "giftify"],
  "260227-BLOG-14-payment-event-architecture-decision.md": ["payment-event-architecture-decision", "payment", "giftify"],
  "260227-BLOG-15-payment-cancel-gap-analysis.md": ["payment-cancel-gap-analysis", "payment", "giftify"],
  "260227-BLOG-16-payment-domain-hexagonal-review.md": ["payment-domain-hexagonal-review", "payment", "giftify"],
  "260227-BLOG-17-pessimistic-lock-vs-cas-concurrency.md": ["pessimistic-lock-vs-cas-concurrency", "spring", "giftify"],
  "260227-BLOG-18-event-internal-external-separation.md": ["event-internal-external-separation", "architecture", "giftify"],
  "260227-BLOG-19-argocd-deployment-debugging-journey.md": ["argocd-deployment-debugging-journey", "infra", "giftify"],
  "260227-BLOG-20-bean-validation-constraint-lifecycle.md": ["bean-validation-constraint-lifecycle", "spring", "giftify"],
  "260227-BLOG-21-spring-modulith-event-comprehensive-guide.md": ["spring-modulith-event-comprehensive-guide", "spring", "giftify"],
  "260227-BLOG-22-modular-monolith-strategy-decision.md": ["modular-monolith-strategy-decision", "architecture", "giftify"],
  "260227-BLOG-23-internal-api-security-annotation.md": ["internal-api-security-annotation", "security", "giftify"],
  "260227-BLOG-24-authentication-annotation-architecture.md": ["authentication-annotation-architecture", "security", "giftify"],
  "260227-BLOG-25-architecture-standardization-guide.md": ["architecture-standardization-guide", "architecture", "giftify"],
  "260227-BLOG-26-money-module-hexagonal-implementation.md": ["money-module-hexagonal-implementation", "payment", "giftify"],
  "260227-BLOG-27-gradle-multi-module-structure.md": ["gradle-multi-module-structure", "architecture", "giftify"],
  "260227-BLOG-28-toss-pg-integration.md": ["toss-pg-integration", "payment", "giftify"],
  "260227-BLOG-29-payment-domain-refactoring.md": ["payment-domain-refactoring", "payment", "giftify"],
  "260227-BLOG-30-payment-state-machine-pattern.md": ["payment-state-machine-pattern", "payment", "giftify"],
  "260227-BLOG-31-idempotency-response-strategies.md": ["idempotency-response-strategies", "payment", "giftify"],
  "260227-BLOG-32-idempotency-concurrency-strategies.md": ["idempotency-concurrency-strategies", "payment", "giftify"],
  "260227-BLOG-33-docker-to-k3s-migration.md": ["docker-to-k3s-migration", "infra", "giftify"],
  "260227-BLOG-34-api-design-patterns.md": ["api-design-patterns", "architecture", "giftify"],
  "260227-BLOG-35-flyway-migration-consolidation.md": ["flyway-migration-consolidation", "infra", "giftify"],
  "260227-BLOG-36-internal-api-response-design.md": ["internal-api-response-design", "architecture", "giftify"],
  "260227-BLOG-37-bff-proxy-cors-analysis.md": ["bff-proxy-cors-analysis", "architecture", "giftify"],
  "260305-BLOG-01-zod-superRefine-validation.md": ["zod-superrefine-validation", "frontend", null],
  "260311-BLOG-01-interview-mobile-a11y-implementation.md": ["interview-mobile-a11y-implementation", "frontend", null],
  "260311-BLOG-01-question-bank-expansion.md": ["question-bank-expansion", "retro", null],
  "260313-BLOG-01-points-crowdsourcing-implementation-plan.md": ["points-crowdsourcing-implementation-plan", "architecture", null],
  "drafts/정신만 차리면 콜백 지옥에서도 빠져나올 수 있다.md": ["escaping-callback-hell", "cs", null],
  "drafts/패러다임이 지배하는 소프트웨어 세상 (w. 함수형 패러다임).md": ["programming-paradigms-functional", "cs", null],
  "drafts/웹 브라우저 프로세싱과 Reflow.md": ["browser-rendering-and-reflow", "frontend", null],
  "drafts/그래픽카드 포괄임금제로 부려먹기.md": ["gpu-compute-for-everything", "cs", null],
  "drafts/캡상추다형성은 무엇일까 (w. C++).md": ["oop-four-pillars-cpp", "cs", null],
  "drafts/260326-blog-draft-load-test-bottleneck.md": ["load-test-hikaricp-bottleneck", "infra", "giftify"],
  "drafts/260326-GIFTIFY-01-argocd-ci-deploy-postmortem.md": ["argocd-ci-deploy-postmortem", "infra", "giftify"],
  "drafts/Character Set과 Collation (feat. UTF-8).md": ["charset-and-collation-utf8", "cs", null],
  "drafts/NodeJS 이벤트 루프와 Spring WebFlux 이벤트 루프.md": ["nodejs-and-webflux-event-loop", "cs", null],
  "drafts/ReactJS와 NodeJS.md": ["reactjs-and-nodejs", "frontend", null],
  "drafts/RPC는 들어봤는데 IPC는 뭐자?.md": ["rpc-and-ipc", "cs", null],
  "drafts/Sync or Async IO.md": ["sync-or-async-io", "cs", null],
};

/** 파일명 접두 YYMMDD -> YYYY-MM-DD. 없으면 원본 파일 수정 시각. */
function dateOf(rel, fm, stat) {
  const raw = fm.date ?? fm.created;
  if (raw) return new Date(raw).toISOString().slice(0, 10);
  const m = path.basename(rel).match(/^(\d{2})(\d{2})(\d{2})-/);
  if (m) return `20${m[1]}-${m[2]}-${m[3]}`;
  return stat.mtime.toISOString().slice(0, 10);
}

/** 계층 태그(#topic/dev/zod, dev/backend/spring)는 마지막 마디만 쓴다. 메타 태그는 뺀다. */
function tagsOf(fm, category) {
  const raw = Array.isArray(fm.tags) ? fm.tags : typeof fm.tags === "string" ? fm.tags.split(/[,\s]+/) : [];
  const out = [];
  for (const t of raw) {
    const s = String(t).replace(/^#/, "");
    if (/^(doctype|source|project|status)\//.test(s)) continue;
    const leaf = s.split("/").pop().trim().toLowerCase();
    if (leaf && !out.includes(leaf)) out.push(leaf);
  }
  if (out.length === 0) out.push(category);
  return out.slice(0, 10);
}

function splitFrontmatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return [{}, text];
  let fm = {};
  try {
    fm = yaml.load(m[1]) ?? {};
  } catch {
    fm = {};
  }
  return [fm, text.slice(m[0].length)];
}

/** 첫 H1 을 제목으로 쓰고 본문에서 뺀다. */
function takeTitle(body, fm, rel) {
  const m = body.match(/^\s*#\s+(.+?)\s*\r?\n/);
  const h1 = m ? m[1].trim() : null;
  let title = fm.title ? String(fm.title).trim() : h1;
  if (!title) title = path.basename(rel, ".md");
  const rest = m && (!fm.title || h1 === title || h1 === String(fm.title).trim()) ? body.slice(m[0].length) : body;
  return [title, rest];
}

/**
 * 요약은 작성자 문장에서 고른다: "## 요약", "## TL;DR", "## 개요" 첫 문단, 없으면 본문 첫 문단.
 * 300자를 넘으면 문장 끝에서 자르고 말줄임표를 붙인다(문장을 새로 쓰지 않는다).
 */
function summaryOf(body) {
  const lines = body.split(/\r?\n/);
  const pick = (start) => {
    const para = [];
    for (let i = start; i < lines.length; i++) {
      const l = lines[i].trim();
      if (!l) {
        if (para.length) break;
        continue;
      }
      if (/^(#|```|\||---|>|- \[|!\[|<)/.test(l)) {
        if (para.length) break;
        continue;
      }
      para.push(l.replace(/^[-*]\s+/, ""));
    }
    return para.join(" ");
  };
  const head = lines.findIndex((l) => /^##\s*(요약|TL;DR|개요|Summary)/i.test(l.trim()));
  let s = head >= 0 ? pick(head + 1) : "";
  if (!s) s = pick(0);
  s = s.replace(/\*\*|`/g, "").trim();
  if (!s) s = "(요약 없음)";
  if (s.length > 300) s = s.slice(0, 297) + "...";
  return s;
}

/**
 * 볼트 안 상대 경로 링크는 블로그에서 열 곳이 없다(velite 가 파일을 복사하려다 실패한다).
 * 옮긴 글이면 /blog/<slug> 로, 아니면 링크를 풀고 글자만 남긴다.
 */
function rewriteLocalLinks(body) {
  const bySource = new Map(Object.entries(MAP).map(([rel, [slug]]) => [path.basename(rel), slug]));
  return body.replace(/(!?)\[([^\]]*)\]\(([^)\s]+)\)/g, (all, bang, label, target) => {
    if (/^(https?:|mailto:|#|\/)/.test(target)) return all;
    const slug = bySource.get(path.basename(decodeURI(target)));
    if (slug && !bang) return `[${label}](/blog/${slug})`;
    return bang ? `(이미지: ${label || target})` : label;
  });
}

function stripWikilinks(body) {
  return rewriteLocalLinks(body)
    .replace(/!\[\[([^\]]+)\]\]/g, (_, a) => `(첨부: ${a})`)
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1");
}

function yamlStr(s) {
  return JSON.stringify(s);
}

let written = 0;
const rows = [];
for (const [rel, [slug, category, project]] of Object.entries(MAP)) {
  const src = path.join(VAULT, rel);
  if (!fs.existsSync(src)) {
    console.error(`없음: ${rel}`);
    process.exitCode = 1;
    continue;
  }
  const text = fs.readFileSync(src, "utf8");
  const [fm, body0] = splitFrontmatter(text);
  const [title, body1] = takeTitle(body0, fm, rel);
  const body = stripWikilinks(body1).replace(/^\s+/, "");
  const lines = [
    "---",
    `title: ${yamlStr(title.slice(0, 100))}`,
    `summary: ${yamlStr(summaryOf(body))}`,
    `publishedAt: ${dateOf(rel, fm, fs.statSync(src))}`,
    `category: ${category}`,
    `tags: [${tagsOf(fm, category).map(yamlStr).join(", ")}]`,
    "status: draft",
    ...(project ? [`project: ${project}`] : []),
    `source: ${yamlStr(`vault:01-Projects/blog/${rel}`)}`,
    "---",
    "",
  ];
  const out = path.join(OUT, category, `${slug}.md`);
  rows.push(`${category}/${slug}.md  <- ${rel}`);
  if (DRY) continue;
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, lines.join("\n") + body);
  written++;
}
console.log(rows.join("\n"));
console.log(DRY ? `dry-run ${rows.length}건` : `작성 ${written}건`);
