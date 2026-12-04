import { expressionStatusOf, type Expression, type ExpressionStatus } from "../src/domain/interview/Expression";
import { parseFrontmatter } from "./frontmatter";

/**
 * `content/expressions/*.md` 한 파일을 읽고 status 줄만 바꾼다 (C9K-467). 파일을 만드는 쪽은
 * scripts/expressions-plan.mjs 의 expressionFile 이고 스키마의 SSOT 는 velite.config.ts 다.
 */

/** velite.config.ts 의 expressions.ref 와 같은 모양 */
const REF = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:c[1-9][0-9]?$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const BOM = "\uFEFF";

/** YAML 의 따옴표 하나를 벗긴다. 작은따옴표 안의 `''` 는 `'` 하나다. 큰따옴표는 parseFrontmatter 가 이미 벗긴다 */
function unquote(value: unknown): unknown {
  if (typeof value !== "string" || value.length < 2) return value;
  if (value.startsWith("'") && value.endsWith("'")) return value.slice(1, -1).replace(/''/g, "'");
  return value;
}

/**
 * 표현 파일 본문을 읽는다. frontmatter 가 깨졌거나 ref, approvedAt, status 가 틀리면 null 이다.
 * velite 가 받는 모양 가운데 손으로 고친 파일에서 생기기 쉬운 것(BOM, CRLF 줄바꿈, 작은따옴표 값)도 읽는다(C9K-469 L-d).
 * 그렇지 않으면 빌드에는 들어가는 파일이 승인 화면 목록에서만 조용히 빠진다
 */
export function readExpressionFile(raw: string): Expression | null {
  const text = (raw.startsWith(BOM) ? raw.slice(1) : raw).replace(/\r\n/g, "\n");
  let parsed;
  try {
    parsed = parseFrontmatter(text);
  } catch {
    return null;
  }
  const ref = unquote(parsed.frontmatter.ref);
  const approvedAt = unquote(parsed.frontmatter.approvedAt);
  const status = expressionStatusOf(unquote(parsed.frontmatter.status));
  if (typeof ref !== "string" || !REF.test(ref) || typeof approvedAt !== "string" || !DAY.test(approvedAt) || !status) {
    return null;
  }
  return { ref, approvedAt, status, text: parsed.body.trim() };
}

/**
 * frontmatter 의 status 줄만 바꾼 본문. 나머지 바이트(BOM, 줄바꿈, ref, approvedAt, 본문)는 그대로 둔다. git diff 에
 * status 한 줄만 보이게 하려고 직렬화기(serializeFrontmatter)로 다시 쓰지 않는다. 줄바꿈은 첫 줄의 것을 따른다
 * (CRLF 파일에 LF 줄을 섞지 않는다, C9K-469 L-d).
 * status 줄이 없으면(velite 기본값 draft) 닫는 구분선 앞에 넣는다. frontmatter 가 없으면 null 이다
 */
export function withStatus(raw: string, status: ExpressionStatus): string | null {
  const bom = raw.startsWith(BOM) ? BOM : "";
  const text = raw.slice(bom.length);
  const eol = text.startsWith("---\r\n") ? "\r\n" : text.startsWith("---\n") ? "\n" : null;
  if (eol === null) return null;
  const open = 3 + eol.length;
  const end = text.indexOf(`${eol}---`, open - eol.length);
  if (end === -1) return null;
  const block = end < open ? "" : text.slice(open, end);
  const rest = text.slice(end);
  const lines = block === "" ? [] : block.split(eol);
  const at = lines.findIndex((line) => /^status\s*:/.test(line));
  if (at === -1) lines.push(`status: ${status}`);
  else lines[at] = `status: ${status}`;
  return `${bom}---${eol}${lines.join(eol)}${rest}`;
}
