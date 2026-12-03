import type { CSSProperties } from "react";
import type { Evidence } from "@/lib/landing/spec";

/**
 * 자랑거리 카드 아래에 붙는 근거. 숫자 막대, 흐름 그림, 화면 녹화 세 가지다.
 * 막대와 노드가 차례로 나타나는 움직임은 CSS 가 한다(부모의 data-shown 이 켜면 시작).
 * 값과 글자는 모두 마크업에 있어, 움직임이 꺼져도 읽힌다.
 */
export default function EvidenceView({ evidence }: { evidence: Evidence }) {
  if (evidence.kind === "bars") {
    return (
      <div className="landing-evidence" data-kind="bars">
        {evidence.rows.map((row) => (
          <div key={row.label} className="landing-bar">
            <span>{row.label}</span>
            <i style={{ "--w": `${row.value}%` } as CSSProperties} aria-hidden="true" />
            <em>{row.display}</em>
          </div>
        ))}
      </div>
    );
  }
  if (evidence.kind === "flow") {
    return (
      <ol className="landing-evidence landing-flow" data-kind="flow">
        {evidence.nodes.map((node, k) => (
          <li key={node} style={{ "--k": k } as CSSProperties}>
            {node}
          </li>
        ))}
      </ol>
    );
  }
  // 화면 녹화. 파일이 없는 카드는 내보내기 전에 걸러진다(visibleBrags)
  if (!evidence.src) return null;
  return (
    <figure className="landing-evidence landing-recording" data-kind="recording">
      <video src={evidence.src} poster={evidence.poster} controls muted playsInline preload="none" aria-label={evidence.caption} />
      <figcaption>{evidence.caption}</figcaption>
    </figure>
  );
}
