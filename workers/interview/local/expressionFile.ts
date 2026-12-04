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
 * frontmatter 의 status 줄만 바꾼 본문. 나머지 바이트(BOM, 각 줄의 줄바꿈, ref, approvedAt, 본문)는 그대로 둔다. git diff 에
 * status 한 줄만 보이게 하려고 직렬화기(serializeFrontmatter)로 다시 쓰지 않는다.
 *
 * 닫는 구분선은 readExpressionFile 과 같은 관용도로 찾는다(`---` 로 시작하는 첫 줄, 줄바꿈은 LF 든 CRLF 든). 읽기는
 * 되는데 쓰기가 null 이면 승인 취소가 published 를 남기기 때문이다(PR #61 리뷰 중간 1). 줄바꿈은 줄마다 원래 것을 지킨다.
 * status 줄이 없으면(velite 기본값 draft) 닫는 구분선 앞에 넣고, 그 앞 줄의 줄바꿈을 쓴다. frontmatter 가 없으면 null 이다
 */
export function withStatus(raw: string, status: ExpressionStatus): string | null {
  const bom = raw.startsWith(BOM) ? BOM : "";
  // 줄과 그 줄의 줄바꿈을 짝으로 나눈다. 마지막 조각은 줄바꿈이 없을 수 있다
  const parts = raw.slice(bom.length).split(/(\r?\n)/);
  const lines: { text: string; eol: string }[] = [];
  for (let i = 0; i < parts.length; i += 2) lines.push({ text: parts[i], eol: parts[i + 1] ?? "" });
  if (lines.length < 2 || lines[0].text !== "---" || lines[0].eol === "") return null;
  const close = lines.findIndex((line, i) => i > 0 && line.text.startsWith("---"));
  if (close === -1) return null;
  const at = lines.findIndex((line, i) => i > 0 && i < close && /^status\s*:/.test(line.text));
  if (at !== -1) lines[at] = { text: `status: ${status}`, eol: lines[at].eol };
  else lines.splice(close, 0, { text: `status: ${status}`, eol: lines[close - 1].eol });
  return bom + lines.map((line) => line.text + line.eol).join("");
}
