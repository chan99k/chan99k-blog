/**
 * 선택 첨부(조각 6, C9K-433)의 브라우저 쪽 계산. DOM 을 모르는 순수 함수만 둔다(테스트가 node 환경이다).
 * DOM 에서 글자를 모으는 일은 components/chat/SelectionWatcher.tsx 가 한다.
 *
 * 서버에 보내는 것은 문서 이름과 문단 id, 시작과 끝 위치뿐이다(selectionPayload). 고른 글자는 화면의 미리보기에만 쓰고
 * 보내지 않는다. 서버가 자기 자료(CORPUS 의 발행 글)에서 글자를 꺼낸다(워커 domain/chat/Selection.ts).
 *
 * 위치는 자료의 문단 글자 기준이다. 빌드가 문단 글자를 만들 때 공백을 하나로 접고 앞뒤를 잘랐으므로(src/lib/paragraphs.ts 의
 * squash), 화면의 글자도 같은 방식으로 접은 뒤의 길이로 잰다.
 */
import { MAX_SELECTION_PARAGRAPHS } from "@interview-domain/chat/Selection";
import type { RouteInfo } from "./routeInfo";

export { MAX_SELECTION_PARAGRAPHS };

export interface SelectionRangeInput {
  /** 문단 id (`p-...`) */
  id: string;
  /** 문단의 화면 글자 전체(접기 전) */
  full: string;
  /** 문단 처음부터 선택 시작까지의 화면 글자(접기 전) */
  beforeStart: string;
  /** 문단 처음부터 선택 끝까지의 화면 글자(접기 전) */
  beforeEnd: string;
}

export interface Attachment {
  /** `post:<slug>` 또는 `project:<slug>` */
  doc: string;
  paragraphs: { id: string; start: number; end: number }[];
  /** 화면에만 보이는 미리보기. 서버에 보내지 않는다 */
  preview: string;
}

export type AttachResult =
  | { ok: true; attachment: Attachment }
  | { ok: false; reason: "empty" | "too_many" };

export const TOO_MANY_NOTICE = `한 번에 ${MAX_SELECTION_PARAGRAPHS}문단까지 첨부할 수 있습니다`;
const PREVIEW_CHARS = 60;

/** 빌드와 같은 접기. 공백 묶음을 한 칸으로 바꾸고 앞뒤를 자른다 */
export const squash = (text: string) => text.replace(/\s+/g, " ").trim();

/** 접기 전 앞부분의 글자가 접은 뒤 몇 글자인가. 앞 공백은 잘리고, 끝 공백 묶음은 한 칸으로 센다 */
export function squashedLength(prefix: string): number {
  return prefix.replace(/\s+/g, " ").replace(/^ /, "").length;
}

/** 글과 프로젝트 소개 화면에서만 첨부한다. 그 밖의 화면은 null */
export function docForRoute(route: RouteInfo): string | null {
  if (route.kind === "blogPost") return `post:${route.slug}`;
  if (route.kind === "projectDetail") return `project:${route.slug}`;
  return null;
}

/**
 * 고른 문단들을 첨부로 바꾼다. 빈 문단(시작과 끝이 같다)은 뺀다. 남은 문단이 세 개를 넘으면 첨부하지 않는다.
 * 위치는 문단 글자 길이 안으로 자른다(화면과 자료의 글자가 조금 어긋나도 범위 밖으로 나가지 않게). 최종 판정은 서버가 한다
 */
export function buildAttachment(doc: string, ranges: readonly SelectionRangeInput[]): AttachResult {
  const parts = ranges
    .map((r) => {
      const text = squash(r.full);
      const start = Math.min(squashedLength(r.beforeStart), text.length);
      const end = Math.min(squashedLength(r.beforeEnd), text.length);
      return { id: r.id, start, end, text: text.slice(start, end) };
    })
    .filter((p) => p.end > p.start && p.text.trim() !== "");
  if (parts.length === 0) return { ok: false, reason: "empty" };
  if (parts.length > MAX_SELECTION_PARAGRAPHS) return { ok: false, reason: "too_many" };
  const joined = squash(parts.map((p) => p.text).join(" "));
  const preview = [...joined].length > PREVIEW_CHARS ? `${[...joined].slice(0, PREVIEW_CHARS).join("")}…` : joined;
  return {
    ok: true,
    attachment: { doc, paragraphs: parts.map(({ id, start, end }) => ({ id, start, end })), preview },
  };
}

/** 서버에 보내는 모양. 미리보기 글자는 싣지 않는다 */
export function selectionPayload(attachment: Attachment): {
  doc: string;
  paragraphs: { id: string; start: number; end: number }[];
} {
  return {
    doc: attachment.doc,
    paragraphs: attachment.paragraphs.map(({ id, start, end }) => ({ id, start, end })),
  };
}

/**
 * 화면이 쓰는 첨부. 채팅을 쓸 수 있을 때만 붙어 있는 첨부를 돌려준다(2026-12-04 소유자 결정).
 * 쓸 수 없으면 null 이라 첨부 줄도, 질문 줄을 위로 올리는 제안 순서도, 요청의 selection 도 없다
 */
export function activeAttachment(canAttach: boolean, attachment: Attachment | null): Attachment | null {
  return canAttach ? attachment : null;
}

export interface SelectionGateDeps {
  /** 지금 선택으로 첨부를 만든다. 본문 문단에 걸친 선택이 없으면 null */
  read(): AttachResult | null;
  /** 채팅을 쓸 수 있는가(inviteChat 의 canAttach) */
  canAttach(): boolean;
  /** 상태를 한 번 읽는다(inviteChat.probe) */
  probe(): Promise<void>;
  attach(attachment: Attachment): void;
  tooMany(): void;
  /** 이 선택을 읽기 시작한 화면이 아직 그대로인가. 상태를 읽는 동안 화면이 바뀌면 false 다(없으면 늘 true) */
  alive?(): boolean;
}

/**
 * 본문에서 선택이 끝났을 때(마우스나 키를 뗐을 때) 할 일(2026-12-04 소유자 결정: 게으른 probe).
 * 본문 문단을 고르지 않았으면 아무것도 묻지 않는다. 그래서 읽기만 하는 방문자의 요청은 0건이다.
 * 처음 고른 순간 상태를 모르면 한 번 읽고, 쓸 수 있으면 그때의 선택을 다시 읽어 첨부한다.
 * 읽는 동안 화면이 바뀌었으면(alive 가 false) 첨부하지 않는다.
 */
export async function handleSelection(deps: SelectionGateDeps): Promise<void> {
  const first = deps.read();
  if (!first || (!first.ok && first.reason === "empty")) return;
  if (!deps.canAttach()) {
    await deps.probe();
    if (!deps.canAttach()) return;
  }
  // 상태를 읽는 동안 다른 화면으로 갔다. 옛 화면의 문서로 새 화면의 선택을 첨부하지 않는다
  if (deps.alive && !deps.alive()) return;
  // 상태를 읽는 동안 선택이 바뀌었을 수 있다
  const result = deps.read();
  if (!result) return;
  if (result.ok) deps.attach(result.attachment);
  else if (result.reason === "too_many") deps.tooMany();
}
