"use client";

import { Fragment, type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { formatPeriod } from "@/components/board/ProjectCard";
import { useMediaQuery } from "@/components/shell/useMediaQuery";
import { bragHref, resolveScenes, visibleBrags, type SceneChecked, type SceneCopy, type SceneRegistry } from "@/lib/landing/spec";
import Aurora from "./Aurora";
import BragCard from "./BragCard";
import SceneStage from "./SceneStage";
import { measureStory, type StoryMetrics } from "./metrics";
import { defaultScene } from "./scenes/defaultScene";
import { SCENES } from "./scenes";
import { StoryContext } from "./StoryContext";
import Timeline from "./Timeline";
import Yarn from "./Yarn";

/**
 * 장면에 올리는 프로젝트. withComposedScene 을 거친 값만 대입된다(SceneChecked, C9K-455).
 * 구성이 없는 프로젝트의 문구가 페이지 데이터에 실리지 않게 하는 단계를 타입으로 강제한다
 */
export type StoryProject = SceneChecked<{
  slug: string;
  title: string;
  summary: string;
  techStack: string[];
  permalink: string;
  startDate: string;
  endDate?: string;
  /** 프로젝트 파일의 장면 문구. 서버가 랜딩에 보이고 장면 구성(SCENES)이 있는 프로젝트의 것만 넘긴다(withComposedScene) */
  scene?: SceneCopy;
}>;

/**
 * 첫 화면의 장면들. 프로젝트(순서와 노출은 서버가 이미 정했다)마다 장면 하나와 자랑거리 카드가
 * 이어지고, 그 뒤로 실이 내려간다. 서버 렌더와 JS 가 없는 화면은 펼친 모습이다(진행도 1, 카드는 보임).
 *
 * 장면 규격이 없는 프로젝트는 프로젝트 파일의 제목, 요약, 기간으로 기본 장면이 나온다.
 * 이 파일이 아는 것은 SceneSpec 타입과 SCENES 구성 목록뿐이다. 글자는 프로젝트의 scene 에서 온다. 그림 부품의 구현은 모른다.
 */
export default function LandingStory({
  projects,
  publishedPostSlugs,
  registry = SCENES,
}: {
  projects: StoryProject[];
  publishedPostSlugs: string[];
  /** 시험에서 규격을 바꿔 끼우는 자리. 화면은 기본값(SCENES)을 쓴다 */
  registry?: SceneRegistry;
}) {
  const items = useMemo(() => resolveScenes(projects, registry, defaultScene), [projects, registry]);
  const published = useMemo(() => new Set(publishedPostSlugs), [publishedPostSlugs]);
  // 움직임을 줄인 설정과 폰은 같은 펼친 모습이다(globals.css 의 같은 media 와 짝). 서버는 true 로 그린다
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)", true);
  const phone = useMediaQuery("(max-width: 767px)", true);
  const reduced = reducedMotion || phone;
  const rootRef = useRef<HTMLDivElement>(null);
  const [metrics, setMetrics] = useState<StoryMetrics | null>(null);

  // 크기가 바뀔 때만 한 번 잰다(레일 펴기, 창 크기, 글꼴 로드, 움직임 설정 전환). 스크롤 중에는 재지 않는다
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let raf = 0;
    const measure = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setMetrics(measureStory(root)));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    window.addEventListener("resize", measure);
    void document.fonts?.ready.then(measure);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [items.length]);

  const sceneList = useMemo(
    () => items.map(({ spec }) => ({ id: spec.slug, name: spec.name, colors: spec.colors })),
    [items],
  );
  const value = useMemo(() => ({ metrics, reduced, scenes: sceneList }), [metrics, reduced, sceneList]);

  if (items.length === 0) return null;

  return (
    <StoryContext.Provider value={value}>
      <div ref={rootRef} className="landing-story" aria-label="프로젝트" role="region">
        <Aurora />
        <Yarn />
        {items.map(({ project, spec, composed }) => {
          const brags = visibleBrags(spec.brags);
          const period = spec.period ?? formatPeriod(project.startDate, project.endDate);
          return (
            <Fragment key={spec.slug}>
              <section
                id={`scene-${spec.slug}`}
                className="landing-scene"
                data-scene-id={spec.slug}
                // 구성으로 그린 장면의 표식. 누출 검사(scripts/scene-leak.mjs)가 out/index.html 에서 읽는다(C9K-455)
                data-scene-composed={composed ? "" : undefined}
                aria-label={spec.name}
                style={{ "--c1": spec.colors[0], "--c2": spec.colors[1] } as CSSProperties}
              >
                <SceneStage spec={spec} permalink={project.permalink} period={period} />
              </section>
              {brags.length > 0 && (
                <section
                  className="landing-brags"
                  data-brags-id={spec.slug}
                  aria-label={`${spec.name}에서 한 일`}
                  style={{ "--c1": spec.colors[0], "--c2": spec.colors[1] } as CSSProperties}
                >
                  {brags.map((brag, i) => (
                    <BragCard key={brag.id} brag={brag} href={bragHref(brag, published)} side={i % 2 === 0 ? "left" : "right"} />
                  ))}
                </section>
              )}
            </Fragment>
          );
        })}
        <Timeline />
      </div>
    </StoryContext.Provider>
  );
}
