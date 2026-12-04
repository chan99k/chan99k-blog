/**
 * 채팅바의 제안 줄을 만드는 순수 함수들(C9K-398 결정 1, C9K-412 결정 5).
 *
 * 채팅바는 입력 하나로 세 가지를 한다: 화면 이동, 글과 프로젝트 검색, 질문.
 * 질문 줄을 고르면 그 문장을 초대 채팅으로 넘긴다(조각 5). 보낼지, 동의 판을 띄울지, 초대 링크가 필요하다고
 * 안내할지는 lib/inviteChat.ts 가 정한다. 미리 쓴 답(프리셋)은 글자 비교로 이어 줄로 내보내고, 고르면 빌드가 만든
 * JSON 의 답을 보여 준다. 이 모듈과 채팅바 컴포넌트는 `/api/*` 를 부르지 않는다. 서버 호출은 lib/chatApi.ts 하나가
 * 맡는다(ADR-036, chatbar.test.ts 가 검사한다).
 */
import { matchPresets, type FaqEntry } from "./faq";
import { search, type SearchDoc, type SearchHit } from "./search";

export const FREE_QUESTION_NOTICE = "자유 질문은 초대 링크가 있어야 합니다";
export const EXTERNAL_TARGET_NOTICE = "이 사이트 밖의 주소로는 이동하지 않습니다";

/** 제안 줄에 보이는 검색 결과의 상한. 줄이 많으면 화면 아래에서 위로 자라는 목록이 본문을 덮는다 */
export const SEARCH_ROW_LIMIT = 6;

export interface NavTarget {
  url: string;
  label: string;
  /** 이 낱말들의 앞부분을 입력하면 이동 줄이 뜬다. label 도 포함해서 적는다 */
  names: string[];
}

const PUBLIC_TARGETS: NavTarget[] = [
  { url: "/", label: "홈", names: ["홈", "home"] },
  { url: "/projects", label: "프로젝트", names: ["프로젝트", "projects"] },
  { url: "/blog", label: "글", names: ["글", "블로그", "blog"] },
];

/** 면접은 소유자 전용 화면이라 소유자에게만 이동 줄로 뜬다(C9K-405 결정 5) */
const OWNER_TARGETS: NavTarget[] = [
  { url: "/interview", label: "모의 면접", names: ["모의 면접", "면접", "interview"] },
  // "면접"만 치면 위의 모의 면접이 먼저 온다. 순서가 곧 우선순위다
  { url: "/interview/history", label: "면접 기록", names: ["면접 기록", "기록", "history"] },
  { url: "/interview/review", label: "승인", names: ["승인", "표현 후보", "review"] },
];

export function navTargets(owner: boolean): NavTarget[] {
  return owner ? [...PUBLIC_TARGETS, ...OWNER_TARGETS] : PUBLIC_TARGETS;
}

export type Suggestion =
  | { kind: "nav"; id: string; url: string; label: string }
  | { kind: "hit"; id: string; url: string; hit: SearchHit }
  | { kind: "question"; id: "question"; text: string }
  /** 입력과 글자가 겹치는 미리 쓴 답. 고르면 모델 없이 답과 출처가 뜬다(C9K-401 결정 8) */
  | { kind: "preset"; id: string; faqId: string; text: string };

/**
 * 입력이 문장 형태인가. 문장이면 질문 줄이 맨 위에 온다.
 *
 * 형태소를 보지 않는 어림이다. 물음표가 있거나, 낱말이 셋 이상이거나, 흔한 종결 어미로 끝나면
 * 문장으로 본다. 틀려도 줄의 순서만 달라지고 검색 줄과 질문 줄은 둘 다 목록에 남는다.
 */
export function looksLikeSentence(query: string): boolean {
  const text = query.trim();
  if (text.length < 4) return false;
  if (/[?？]/.test(text)) return true;
  if (text.split(/\s+/).length >= 3) return true;
  return /(나요|까요|인가요|ㄴ가요|습니까|합니까|세요|어요|아요|해요|했나요|줘요|주세요|입니다|습니다)[.!]?$/.test(text);
}

/**
 * 같은 사이트 안의 경로인가. `/` 하나로 시작하는 것만 받는다.
 * `//host` 와 `/\\host` 는 브라우저가 다른 호스트로 읽고, 점 세그먼트는 풀리면서 그런 모양이 된다. 검색 인덱스는 빌드 산출물이라
 * 그런 주소가 들어올 길은 없지만, 채팅바가 바깥으로 보내는 통로가 되지 않게 여기서 한 번 더 거른다.
 */
export function isInternalPath(url: string): boolean {
  if (!looksInternal(url)) return false;
  // 원본만 보면 `/..//host` 나 `/%2e%2e//host` 가 지나간다. 브라우저가 점 세그먼트를 풀고 나면
  // 경로가 `//host` 가 되기 때문이다. 풀린 결과를 같은 기준으로 한 번 더 본다
  // (워커의 return-to.ts 가 같은 문제를 같은 방법으로 닫았다)
  try {
    const resolved = new URL(url, PROBE_ORIGIN);
    return resolved.origin === PROBE_ORIGIN && looksInternal(resolved.pathname + resolved.search + resolved.hash);
  } catch {
    return false;
  }
}

// 판정용 가짜 오리진. 상대 경로를 풀었을 때 오리진이 바뀌는지만 본다
const PROBE_ORIGIN = "https://chatbar.invalid";

function looksInternal(url: string): boolean {
  return url.startsWith("/") && !url.startsWith("//") && !/[\\\u0000-\u001f\u007f]/.test(url);
}

function matchesName(name: string, query: string): boolean {
  return name.toLowerCase().startsWith(query);
}

/**
 * 입력 한 줄로 제안 목록을 만든다.
 *
 * - 화면 이름의 앞부분을 입력하면 이동 줄이 뜬다
 * - 검색 줄과 질문 줄이 한 목록에 나온다. 검색 결과가 0건이면 질문 줄만 남는다
 * - 입력이 문장 형태면 질문 줄이 맨 위에 와서 기본 선택이 된다
 * - 글자가 겹치는 미리 쓴 답이 있으면 줄로 낸다. 문장 형태의 입력에서는 가장 위에 온다(모델 없이 답할 수
 *   있는 쪽이 자유 질문 안내보다 쓸모 있다)
 */
export function buildSuggestions(input: {
  query: string;
  index: readonly SearchDoc[];
  owner: boolean;
  presets?: readonly FaqEntry[];
  /** 글의 부분이 첨부되어 있다(조각 6). 그러면 질문 줄이 맨 위에 온다. 첨부는 질문과 함께만 쓰이기 때문이다 */
  preferQuestion?: boolean;
}): Suggestion[] {
  const text = input.query.trim();
  if (text.length === 0) return [];

  const lowered = text.toLowerCase();
  const nav: Suggestion[] = navTargets(input.owner)
    .filter((target) => target.names.some((name) => matchesName(name, lowered)))
    .map((target) => ({ kind: "nav", id: `nav:${target.url}`, url: target.url, label: target.label }));

  const hits: Suggestion[] = search(
    input.index.filter((doc) => isInternalPath(doc.url)),
    text,
    SEARCH_ROW_LIMIT,
  ).map((hit) => ({
    kind: "hit",
    id: `hit:${hit.doc.kind}:${hit.doc.slug}`,
    url: hit.doc.url,
    hit,
  }));

  const presets: Suggestion[] = matchPresets(text, input.presets ?? []).map((entry) => ({
    kind: "preset",
    id: `preset:${entry.id}`,
    faqId: entry.id,
    text: entry.question,
  }));

  const question: Suggestion = { kind: "question", id: "question", text };

  if (input.preferQuestion) return [question, ...presets, ...nav, ...hits];
  return looksLikeSentence(text)
    ? [...presets, question, ...nav, ...hits]
    : [...nav, ...presets, ...hits, question];
}

export interface HitRow {
  text: string;
  ranges: ReadonlyArray<[number, number]>;
  /** 줄 오른쪽 꼬리표 */
  tag: string;
}

const KIND_LABEL: Record<SearchDoc["kind"], string> = { post: "글", project: "프로젝트" };

/**
 * 검색 줄 하나에 무엇을 보여 줄지 정한다(C9K-398 정정).
 * 제목에서 찾았으면 제목을 보여 주고 꼬리표에 종류를 적는다. 본문이나 요약에서 찾았으면
 * 검색어 앞뒤만 자른 발췌를 보여 주고 꼬리표에 그 글의 제목을 적는다.
 */
export function hitRow(hit: SearchHit): HitRow {
  if (hit.titleRanges.length > 0 || hit.snippetRanges.length === 0) {
    return { text: hit.doc.title, ranges: hit.titleRanges, tag: KIND_LABEL[hit.doc.kind] };
  }
  return { ...cropAround(hit.snippet, hit.snippetRanges), tag: hit.doc.title };
}

/** 한 줄에 들어가는 발췌 길이. 줄은 넘치면 말줄임표로 잘리므로 검색어가 앞쪽에 와야 보인다 */
const ROW_LEAD = 14;
const ROW_LENGTH = 72;

/** 첫 강조 구간이 줄 앞쪽에 오도록 발췌를 다시 자르고, 강조 구간을 새 좌표로 옮긴다 */
function cropAround(
  snippet: string,
  ranges: ReadonlyArray<[number, number]>,
): Pick<HitRow, "text" | "ranges"> {
  const start = Math.max(0, ranges[0][0] - ROW_LEAD);
  const end = Math.min(snippet.length, start + ROW_LENGTH);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < snippet.length ? "…" : "";
  const offset = prefix.length - start;
  return {
    text: `${prefix}${snippet.slice(start, end)}${suffix}`,
    ranges: ranges
      .filter(([s, e]) => s >= start && e <= end)
      .map(([s, e]) => [s + offset, e + offset] as [number, number]),
  };
}

export type Activation =
  | { type: "navigate"; url: string }
  | { type: "notice"; message: string }
  | { type: "answer"; faqId: string }
  | { type: "ask"; question: string };

/**
 * 제안 줄을 골랐을 때 일어나는 일.
 * 질문 줄은 그 문장을 초대 채팅으로 넘긴다. 익명 방문자는 그 뒤에 초대 링크가 필요하다는 안내(FREE_QUESTION_NOTICE)만
 * 받는다(lib/inviteChat.ts). 미리 쓴 답 줄은 어느 방문자에게나 같은 답을 보여 준다(턴을 쓰지 않는다).
 */
export function activate(suggestion: Suggestion): Activation {
  if (suggestion.kind === "preset") return { type: "answer", faqId: suggestion.faqId };
  if (suggestion.kind === "question") return { type: "ask", question: suggestion.text };
  if (!isInternalPath(suggestion.url)) return { type: "notice", message: EXTERNAL_TARGET_NOTICE };
  return { type: "navigate", url: suggestion.url };
}
