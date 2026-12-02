import { stagePhases } from "@/lib/landing/phases";

/**
 * 자리 표시 그림. 실제 일러스트가 들어오기 전까지 Giftify 와 같은 네 단계(a 에서 d)로 움직인다.
 * 일러스트를 넣을 때는 이 부품 대신 같은 규격(SceneArt)의 컴포넌트를 장면 파일에서 지정하면 된다.
 */
export default function PlaceholderArt({ progress, label, chips }: { progress: number; label: string; chips: readonly string[] }) {
  const { a, b, c, d } = stagePhases(progress);
  const phases = [b, c, d];
  return (
    <div className="landing-art landing-ph" aria-hidden="true">
      <div
        className="landing-ph-tile"
        style={{ opacity: 0.25 + a * 0.75, transform: `scale(${0.7 + a * 0.3}) rotate(${(1 - a) * -12}deg)` }}
      >
        {label}
      </div>
      {chips.slice(0, 3).map((chip, i) => (
        <span
          key={chip}
          className="landing-ph-chip"
          data-slot={i}
          style={{ opacity: phases[i], transform: `translateY(${(1 - phases[i]) * 16}px)` }}
        >
          {chip}
        </span>
      ))}
    </div>
  );
}
