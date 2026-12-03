import type { ReactElement } from "react";

/**
 * 장면의 규격(C9K-419 결정 12). 장면 하나는 이름, 색 두 개, 그림 부품, 설명 글, 자랑거리 목록을 받는다.
 *
 * 그림 부품이 받는 입력은 스크롤 진행도(0 에서 1) 하나뿐이다. 다른 값을 요구하는 컴포넌트는
 * SceneArt 에 대입되지 않으므로, 선물 상자 그림을 다른 구현으로 바꿀 때 바꿀 곳은 그 부품 하나다.
 * 랜딩의 나머지(무대, 실, 배경 빛, 타임라인)는 이 파일의 타입만 안다.
 */

/** 그림 부품이 받는 입력. 이 객체에 필드를 더하면 모든 그림 부품이 영향을 받는다. 더하지 않는다 */
export type SceneArtProps = { readonly progress: number };

/** 그림 부품. 스크롤 진행도 하나로 모습이 정해지는 순수한 함수형 컴포넌트다 */
export type SceneArt = (props: SceneArtProps) => ReactElement | null;

/** 숫자 막대. value 는 막대 길이(0 에서 100)이고 display 는 오른쪽에 적는 값이다. 측정한 값만 싣는다 */
export type EvidenceBars = {
  kind: "bars";
  rows: ReadonlyArray<{ label: string; value: number; display: string }>;
};

/** 흐름 그림. 노드가 차례로 나타난다 */
export type EvidenceFlow = { kind: "flow"; nodes: readonly string[] };

/**
 * 화면 녹화. 파일(src)이 없으면 그 카드를 내보내지 않는다(visibleBrags). 자리만 있는 상자를
 * 방문자에게 보이지 않기 위해서다. 사람이 파일을 public/ 에 넣고 src 를 채우면 카드가 나타난다
 */
export type EvidenceRecording = {
  kind: "recording";
  src?: string;
  poster?: string;
  /** 영상이 보여 주는 것을 글로 적는다. 접근성 이름과 영상이 안 뜰 때의 설명이다 */
  caption: string;
};

export type Evidence = EvidenceBars | EvidenceFlow | EvidenceRecording;

/** 자랑거리 카드 하나 */
export type Brag = {
  id: string;
  /** 카드 위의 작은 분류 이름(예: "구조", "부하") */
  tag: string;
  /** 질문 모양의 제목 */
  title: string;
  body: string;
  /** 연결된 글의 slug. 발행된 글이면 카드 전체가 그 글로 가는 링크가 된다 */
  postSlug?: string;
  evidence?: Evidence;
};

export type SceneSpec = {
  /** 프로젝트 slug. content/projects 의 파일 이름과 같다 */
  slug: string;
  /** 타임라인과 접근성 이름에 쓰는 이름 */
  name: string;
  /** 배경 빛과 강조에 쓰는 색 두 개(#rrggbb) */
  colors: readonly [string, string];
  Art: SceneArt;
  /** 교육 기관이나 기업 이름. "주관" 같은 낱말 없이 이름만 적는다(C9K-419 결정 8) */
  host?: string;
  /** 공식 과정 기간(결정 9). 없으면 프로젝트 파일의 날짜를 쓴다 */
  period?: string;
  /** 설명 글. 문단마다 한 항목. 첫 문단 앞의 제목은 이름이다 */
  paragraphs: readonly string[];
  /** 자랑거리. 비어 있어도 된다(확인되지 않은 프로젝트) */
  brags: readonly Brag[];
};

/** 내보낼 수 있는 자랑거리. 파일이 없는 화면 녹화 카드는 뺀다 */
export function visibleBrags(brags: readonly Brag[]): Brag[] {
  return brags.filter((brag) => !(brag.evidence?.kind === "recording" && !brag.evidence.src));
}

/** 카드가 가는 글의 주소. 발행된 글이 아니면 undefined 라서 눌리지 않는 카드가 된다 */
export function bragHref(brag: Pick<Brag, "postSlug">, publishedSlugs: ReadonlySet<string>): string | undefined {
  return brag.postSlug && publishedSlugs.has(brag.postSlug) ? `/blog/${brag.postSlug}` : undefined;
}

/** 장면의 구성. 어떤 그림을 쓰고 어떤 색으로 칠하는지만 코드가 정한다. 글자는 프로젝트 파일에서 온다 */
export type SceneComposition = {
  /** 배경 빛과 강조에 쓰는 색 두 개(#rrggbb) */
  colors: readonly [string, string];
  Art: SceneArt;
};

/** 프로젝트 파일(content/projects, velite.config.ts 의 scene)이 주는 장면의 문구 */
export type SceneCopy = {
  host?: string;
  period?: string;
  paragraphs: readonly string[];
  brags: readonly Brag[];
};

/** 프로젝트 slug 로 찾는 장면 구성 목록 */
export type SceneRegistry = Readonly<Record<string, SceneComposition>>;

/** 구성에 프로젝트 파일의 제목과 문구를 붙여 장면 규격을 만든다. 문구가 없으면 요약 한 문단이다 */
export function composeScene(
  project: { slug: string; title: string; summary: string; scene?: SceneCopy },
  composition: SceneComposition,
): SceneSpec {
  const { scene } = project;
  return {
    slug: project.slug,
    name: project.title,
    colors: composition.colors,
    Art: composition.Art,
    host: scene?.host,
    period: scene?.period,
    paragraphs: scene?.paragraphs ?? [project.summary],
    brags: scene?.brags ?? [],
  };
}

/**
 * 랜딩에 올릴 프로젝트와 장면 규격을 짝짓는다. 프로젝트의 순서를 그대로 지킨다. 구성이 없는
 * 프로젝트는 fallback 이 만든 기본 장면으로 나온다. 그래서 프로젝트 파일만 만들어도 랜딩에 나타나고,
 * 순서와 노출은 프로젝트 데이터(landingOrder, showOnLanding)만으로 정해진다. 장면 쪽은 모른다.
 * composed 는 구성으로 그렸는지다. 화면은 이것을 장면의 data-scene-composed 표식으로 내보내고,
 * scripts/scene-leak.mjs 가 out/index.html 에서 그 표식을 읽어 문구가 공개된 프로젝트를 안다(C9K-455).
 */
export function resolveScenes<P extends { slug: string; title: string; summary: string; scene?: SceneCopy }>(
  projects: readonly P[],
  registry: SceneRegistry,
  fallback: (project: P) => SceneSpec,
): Array<{ project: P; spec: SceneSpec; composed: boolean }> {
  return projects.map((project) => {
    // withComposedScene 과 같은 판정이다. 상속 속성(constructor 등)을 구성으로 보지 않는다
    const composition = Object.hasOwn(registry, project.slug) ? registry[project.slug] : undefined;
    return composition
      ? { project, spec: composeScene(project, composition), composed: true }
      : { project, spec: fallback(project), composed: false };
  });
}

declare const sceneChecked: unique symbol;

/**
 * withComposedScene 을 거친 프로젝트(C9K-455). 타입에만 있는 표식이라 런타임 값과 페이지 데이터에는 없다.
 * 첫 화면 장면(LandingStory)의 프로젝트 타입(StoryProject)이 이것을 요구하므로, 다른 페이지가 장면을
 * 만들 때도 문구를 거르는 단계를 건너뛰면 타입 검사(next build)에서 막힌다.
 */
export type SceneChecked<P> = P & { readonly [sceneChecked]: true };

/**
 * 장면 구성이 있는 프로젝트만 문구(scene)를 남긴다(C9K-447). 구성이 없는 프로젝트는 기본 장면으로 나와
 * scene 을 그리지 않는데, 넘기면 화면에 안 보여도 문구 전체가 페이지 데이터(RSC payload)에 실린다.
 * 구성을 만들기 전에 미리 써 둔 문구가 공개되지 않도록 서버가 컴포넌트에 넘기기 전에 뺀다.
 * scripts/scene-leak.mjs 가 같은 기준으로 out/ 을 검사한다.
 */
export function withComposedScene<P extends { slug: string; scene?: SceneCopy }>(
  project: P,
  registry: SceneRegistry,
): SceneChecked<P> {
  if (Object.hasOwn(registry, project.slug)) return project as SceneChecked<P>;
  const rest = { ...project };
  delete rest.scene;
  return rest as SceneChecked<P>;
}
