"use client";

import type { MouseEvent } from "react";
import { useActiveScene } from "./hooks";
import { useStory } from "./StoryContext";

/**
 * 오른쪽의 세로 타임라인. 옅은 점이고 이름은 올렸을 때만 보인다. 눌러서 그 프로젝트로 건너뛴다.
 * 링크(#scene-<slug>)라서 JS 가 없어도 건너뛴다. JS 가 있으면 부드럽게 간다(움직임을 줄였으면 바로).
 * 폰에서는 그리지 않는다(범위 밖).
 */
export default function Timeline() {
  const { scenes, reduced, metrics } = useStory();
  const active = useActiveScene();

  const jump = (event: MouseEvent<HTMLAnchorElement>, id: string) => {
    const target = document.getElementById(`scene-${id}`);
    if (!target) return;
    event.preventDefault();
    target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  };

  if (scenes.length === 0) return null;
  return (
    <nav className="landing-timeline" aria-label="프로젝트 타임라인" data-idle={metrics !== null && !reduced && active === null}>
      <ul>
        {scenes.map((scene) => (
          <li key={scene.id}>
            <a href={`#scene-${scene.id}`} aria-current={active === scene.id ? "true" : undefined} onClick={(e) => jump(e, scene.id)}>
              <span>{scene.name}</span>
              <i aria-hidden="true" />
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
