"use client";

import Link from "next/link";
import { stagePhases } from "@/lib/landing/phases";
import type { SceneSpec } from "@/lib/landing/spec";
import { useSceneProgress } from "./hooks";

/**
 * 장면의 무대. 화면에 붙어(sticky) 스크롤 진행도에 따라 그림이 움직이고, 마지막 단계에서
 * 설명 카드가 편지지처럼 그림 뒤에서 나와 펼쳐진다. 카드 전체가 프로젝트 소개로 가는 링크다.
 * 진행도 0 에서 1 까지를 한 번 훑으면 모든 내용이 보이고, 진행도가 1(서버, 움직임 줄임)이면 처음부터 보인다.
 */
export default function SceneStage({ spec, permalink, period }: { spec: SceneSpec; permalink: string; period: string }) {
  const progress = useSceneProgress(spec.slug);
  const { d } = stagePhases(progress);
  const Art = spec.Art;
  const open = 1 - d;

  return (
    <div className="landing-stage">
      <div className="landing-art-slot">
        <Art progress={progress} />
      </div>
      <Link
        href={permalink}
        className="landing-letter"
        style={{
          opacity: d,
          transform: `translate(${open * -42}%, ${open * 14}%) rotate(${open * -6}deg) scale(${0.5 + d * 0.5})`,
        }}
      >
        <span className="landing-kick">
          {spec.host && <span className="landing-host">{spec.host}</span>}
          <span className="code-label">{`// ${period}`}</span>
        </span>
        <h2>{spec.name}</h2>
        {spec.paragraphs.map((paragraph) => (
          <p key={paragraph}>{paragraph}</p>
        ))}
        <span className="landing-go" aria-hidden="true">
          →
        </span>
      </Link>
    </div>
  );
}
