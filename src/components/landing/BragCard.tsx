"use client";

import Link from "next/link";
import { useRef } from "react";
import type { Brag } from "@/lib/landing/spec";
import EvidenceView from "./Evidence";
import { useInView } from "./hooks";
import { useStory } from "./StoryContext";

/**
 * 자랑거리 카드와 그 아래 근거. 좌우로 어긋나게 놓이고(side), 화면에 들어오면 떠오른다.
 * 연결된 글이 있으면(href) 단추 없이 카드 전체가 링크다. 글이 없으면 눌리지 않는 카드다.
 */
export default function BragCard({ brag, href, side }: { brag: Brag; href?: string; side: "left" | "right" }) {
  const { reduced } = useStory();
  const ref = useRef<HTMLDivElement>(null);
  const shown = useInView(ref, reduced);

  const inner = (
    <>
      <span className="code-label">{`// ${brag.tag}`}</span>
      <h3 className="landing-brag-title">{brag.title}</h3>
      <p>{brag.body}</p>
      {href && (
        <span className="landing-go" aria-hidden="true">
          →
        </span>
      )}
    </>
  );

  return (
    <div ref={ref} className="landing-brag" data-side={side} data-shown={shown}>
      {href ? (
        <Link href={href} className="landing-brag-card" data-brag-card data-linked>
          {inner}
        </Link>
      ) : (
        <article className="landing-brag-card" data-brag-card>
          {inner}
        </article>
      )}
      {brag.evidence && <EvidenceView evidence={brag.evidence} />}
    </div>
  );
}
