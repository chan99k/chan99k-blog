/**
 * `/faq.json` 의 내용을 만든다. 채팅바가 칩과 미리 쓴 답을 이 JSON 에서 읽는다(모델을 부르지 않는다).
 *
 * 공개 경계는 `status: published` 하나다(ADR-045 결정 2). draft 는 `next dev` 미리보기(includeDrafts)에서만 싣는다.
 * 칩 노출을 끈 FAQ 는 화면이 쓰지 않으므로 싣지 않는다.
 */
import { FAQ_PAYLOAD_VERSION, type AnswerInline, type FaqEntry, type FaqPayload, type FaqSource } from "./faq";

export interface FaqRecord {
  slug: string;
  question: string;
  scope: "all" | "project";
  project?: string;
  chip: boolean;
  order: number;
  status: string;
  blocks: AnswerInline[][];
  sources: FaqSource[];
}

export interface PostRef {
  slug: string;
  status: string;
  project?: string;
}

export function buildFaqPayload(
  faqs: readonly FaqRecord[],
  posts: readonly PostRef[],
  includeDrafts: boolean,
): FaqPayload {
  const visible = (status: string) => status === "published" || includeDrafts;

  const entries: FaqEntry[] = faqs
    .filter((f) => f.chip && visible(f.status))
    .map((f) => ({
      id: f.slug,
      question: f.question,
      scope: f.scope,
      project: f.project ?? null,
      order: f.order,
      blocks: f.blocks,
      sources: f.sources,
    }))
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));

  const postProjects: Record<string, string> = {};
  for (const post of posts) {
    if (post.project && visible(post.status)) postProjects[post.slug] = post.project;
  }

  return { v: FAQ_PAYLOAD_VERSION, faqs: entries, postProjects };
}
