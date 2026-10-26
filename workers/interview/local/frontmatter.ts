/**
 * `content/posts/**` frontmatter를 다루는 최소 파서/직렬화기.
 *
 * 범용 YAML이 아니다 - 이관 스크립트가 실제로 쓰는 방언 하나만 안다: 문자열은
 * JSON 문자열 리터럴로 따옴표를 치고(`title: "..."`), 배열은 JSON 배열로 평평하게
 * 쓰고(`tags: ["a","b"]`), 그 밖(category, status, publishedAt, project, featured)은
 * 따옴표 없는 토큰이다. 레포의 모든 기존 글이 이 모양이다(content/posts 아래 .md 전부 확인).
 * gray-matter/js-yaml을 끌어오지 않는 이유: 이 워커 패키지 node_modules에 없고,
 * 루트의 간접 의존(velite 내부)에 기대면 레이아웃이 바뀌는 순간 조용히 깨진다.
 */

export interface ParsedFrontmatter {
  frontmatter: Record<string, unknown>;
  body: string;
}

const DELIM = "---";

export function parseFrontmatter(raw: string): ParsedFrontmatter {
  if (!raw.startsWith(`${DELIM}\n`)) {
    throw new Error("frontmatter가 '---'로 시작하지 않습니다");
  }
  const end = raw.indexOf(`\n${DELIM}`, DELIM.length + 1);
  if (end === -1) {
    throw new Error("닫는 '---'를 찾지 못했습니다");
  }
  const block = raw.slice(DELIM.length + 1, end);
  // 닫는 "---" 다음 줄바꿈 하나는 구분자이고, 그 뒤가 본문이다.
  const bodyStart = end + 1 + DELIM.length;
  const body = raw.slice(bodyStart).startsWith("\n") ? raw.slice(bodyStart + 1) : raw.slice(bodyStart);

  const frontmatter: Record<string, unknown> = {};
  for (const line of block.split("\n")) {
    if (line.trim() === "") continue;
    const i = line.indexOf(":");
    if (i === -1) throw new Error(`frontmatter 줄을 해석할 수 없습니다: ${line}`);
    const key = line.slice(0, i).trim();
    const raw_ = line.slice(i + 1).trim();
    frontmatter[key] = parseScalar(raw_);
  }
  return { frontmatter, body };
}

function parseScalar(token: string): unknown {
  if (token === "") return undefined;
  if (token === "true") return true;
  if (token === "false") return false;
  if (token.startsWith('"') || token.startsWith("[")) {
    // 문자열 리터럴, 배열 모두 이 방언에서는 JSON과 같은 문법이다.
    return JSON.parse(token);
  }
  return token; // 날짜(2026-02-27), category, status, project 같은 맨 토큰
}

/** key 순서를 고정해 둔다 - diff가 필드 재배치가 아니라 실제 값 변경만 보이도록 */
const KEY_ORDER = [
  "title",
  "summary",
  "publishedAt",
  "category",
  "tags",
  "status",
  "updatedAt",
  "featured",
  "coverImage",
  "project",
  "source",
] as const;

/**
 * 맨 토큰(따옴표 없이)으로 쓰는 키들 - 전부 기존 글이 그렇게 쓰고 있는 enum, 날짜, slug류다.
 * 나머지 문자열 키(title, summary, coverImage, source)는 자유 텍스트라 JSON 문자열로 감싼다.
 */
const BARE_TOKEN_KEYS = new Set(["category", "status", "project", "publishedAt", "updatedAt"]);

export function serializeFrontmatter(frontmatter: Record<string, unknown>, body: string): string {
  const known = new Set<string>(KEY_ORDER);
  const extraKeys = Object.keys(frontmatter).filter((k) => !known.has(k));
  const lines: string[] = [];
  for (const key of [...KEY_ORDER, ...extraKeys]) {
    const value = frontmatter[key];
    if (value === undefined) continue;
    lines.push(`${key}: ${serializeScalar(key, value)}`);
  }
  return `${DELIM}\n${lines.join("\n")}\n${DELIM}\n${body}`;
}

function serializeScalar(key: string, value: unknown): string {
  if (typeof value === "string") {
    return BARE_TOKEN_KEYS.has(key) ? value : JSON.stringify(value);
  }
  if (Array.isArray(value) || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  return String(value);
}
