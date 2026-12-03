import type { SceneArt, SceneSpec } from "@/lib/landing/spec";
import PlaceholderArt from "./PlaceholderArt";

/** 기본 장면이 쓰는 프로젝트 파일의 필드. 글자는 모두 여기서만 가져온다 */
export type DefaultSceneSource = {
  slug: string;
  title: string;
  summary: string;
  techStack: readonly string[];
};

// 팔레트(globals.css)의 accent 와 glow 색이다. 규격은 #rrggbb 로 받는다
const DEFAULT_COLORS = ["#3B5FCC", "#8B7CF6"] as const;

/**
 * 장면 규격이 없는 프로젝트의 기본 장면. 자리 표시 그림, 프로젝트 파일의 제목과 요약, 소개 페이지로 가는
 * 링크(무대가 붙인다)로 나온다. 자랑거리는 없다. 그림과 문구를 따로 만들고 싶으면 scenes/ 에 규격을
 * 더해 이 장면을 대신하게 한다.
 */
export function defaultScene(project: DefaultSceneSource): SceneSpec {
  const Art: SceneArt = ({ progress }) => (
    <PlaceholderArt progress={progress} label={project.title} chips={project.techStack.slice(0, 3)} />
  );
  return {
    slug: project.slug,
    name: project.title,
    colors: DEFAULT_COLORS,
    Art,
    paragraphs: [project.summary],
    brags: [],
  };
}
