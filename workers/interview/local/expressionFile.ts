import { expressionStatusOf, type Expression, type ExpressionStatus } from "../src/domain/interview/Expression";
import { parseFrontmatter } from "./frontmatter";

/**
 * `content/expressions/*.md` 한 파일을 읽고 status 줄만 바꾼다 (C9K-467). 파일을 만드는 쪽은
 * scripts/expressions-plan.mjs 의 expressionFile 이고 스키마의 SSOT 는 velite.config.ts 다.
 */

/** velite.config.ts 의 expressions.ref 와 같은 모양 */
const REF = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:c[1-9][0-9]?$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** 표현 파일 본문을 읽는다. frontmatter 가 깨졌거나 ref, approvedAt, status 가 틀리면 null 이다 */
export function readExpressionFile(raw: string): Expression | null {
  let parsed;
  try {
    parsed = parseFrontmatter(raw);
  } catch {
    return null;
  }
  const { ref, approvedAt } = parsed.frontmatter;
  const status = expressionStatusOf(parsed.frontmatter.status);
  if (typeof ref !== "string" || !REF.test(ref) || typeof approvedAt !== "string" || !DAY.test(approvedAt) || !status) {
    return null;
  }
  return { ref, approvedAt, status, text: parsed.body.trim() };
}

/**
 * frontmatter 의 status 줄만 바꾼 본문. 나머지 바이트(ref, approvedAt, 본문)는 그대로 둔다. git diff 에
 * status 한 줄만 보이게 하려고 직렬화기(serializeFrontmatter)로 다시 쓰지 않는다.
 * status 줄이 없으면(velite 기본값 draft) 닫는 구분선 앞에 넣는다. frontmatter 가 없으면 null 이다
 */
export function withStatus(raw: string, status: ExpressionStatus): string | null {
  if (!raw.startsWith("---\n")) return null;
  const end = raw.indexOf("\n---", 3);
  if (end === -1) return null;
  const block = raw.slice(4, end);
  const rest = raw.slice(end);
  const lines = block.split("\n");
  const at = lines.findIndex((line) => /^status\s*:/.test(line));
  if (at === -1) lines.push(`status: ${status}`);
  else lines[at] = `status: ${status}`;
  return `---\n${lines.join("\n")}${rest}`;
}
