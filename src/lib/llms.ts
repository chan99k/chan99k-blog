/**
 * `/llms.txt` 의 내용. 공개 문서의 목록과 한 줄 설명만 담는다(C9K-406 결정 11).
 * 본문 덤프(knowledge.json 류)는 이 지도 밖이다. 발행된 것만 싣는다(ADR-045 결정 2).
 */

export interface LlmsInput {
  siteUrl: string;
  name: string;
  description: string;
  posts: ReadonlyArray<{ title: string; summary: string; permalink: string; status: string }>;
  projects: ReadonlyArray<{ title: string; summary: string; permalink: string; draft: boolean }>;
  faqs: ReadonlyArray<{ question: string; status: string }>;
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
/** 링크 글자 안의 대괄호는 마크다운 링크 문법을 깨므로 이스케이프한다 */
const linkText = (text: string) => oneLine(text).replace(/[[\]]/g, "\\$&");

export function buildLlmsTxt(input: LlmsInput): string {
  const abs = (path: string) => new URL(path, input.siteUrl).toString();
  const lines: string[] = [`# ${input.name}`, "", `> ${oneLine(input.description)}`];

  const projects = input.projects.filter((p) => !p.draft);
  if (projects.length > 0) {
    lines.push("", "## 프로젝트", "");
    for (const p of projects) lines.push(`- [${linkText(p.title)}](${abs(p.permalink)}): ${oneLine(p.summary)}`);
  }

  const posts = input.posts.filter((p) => p.status === "published");
  if (posts.length > 0) {
    lines.push("", "## 글", "");
    for (const p of posts) lines.push(`- [${linkText(p.title)}](${abs(p.permalink)}): ${oneLine(p.summary)}`);
  }

  const faqs = input.faqs.filter((f) => f.status === "published");
  if (faqs.length > 0) {
    lines.push("", "## FAQ", "");
    for (const f of faqs) lines.push(`- ${oneLine(f.question)}`);
  }

  return `${lines.join("\n")}\n`;
}
