import type { SceneArt } from "@/lib/landing/spec";
import { stagePhases } from "@/lib/landing/phases";

/**
 * Giftify 장면의 그림. 장면 문법의 기준이다(C9K-419 결정 4).
 * 끈이 풀리고(a), 뚜껑이 열리고(b), 선물 셋이 튀어나온다(c). 편지지(d)는 무대가 그린다.
 * 선물 셋은 맡은 모듈(결제, 지갑, 인증)이다. 움직임은 transform 과 opacity 뿐이다.
 *
 * 자리 표시 도형이다. 일러스트로 바꾸려면 SceneArt 규격을 지키는 컴포넌트로 이 파일을 대신하고
 * scenes/giftify.tsx 의 Art 한 줄만 바꾼다.
 */
const GiftifyArt: SceneArt = ({ progress }) => {
  const { a, b, c } = stagePhases(progress);
  return (
    <div className="landing-art landing-gift" aria-hidden="true">
      <div className="landing-gift-box" />
      <div
        className="landing-gift-lid"
        style={{ transform: `translateY(${b * -110}px) rotate(${b * -22}deg)` }}
      />
      <div className="landing-gift-ribbon" style={{ opacity: 1 - a, transform: `scaleY(${1 - a})` }} />
      <div
        className="landing-gift-bow"
        style={{ opacity: 1 - a, transform: `translateY(${a * -70}px) rotate(${a * 50}deg)` }}
      />
      <div
        className="landing-gift-item"
        data-slot="0"
        style={{ opacity: c, transform: `translate(${c * -120}px, ${c * -150}px) rotate(${c * -16}deg) scale(${c})` }}
      >
        결제
      </div>
      <div
        className="landing-gift-item"
        data-slot="1"
        style={{ opacity: c, transform: `translate(0px, ${c * -200}px) scale(${c})` }}
      >
        지갑
      </div>
      <div
        className="landing-gift-item"
        data-slot="2"
        style={{ opacity: c, transform: `translate(${c * 120}px, ${c * -150}px) rotate(${c * 16}deg) scale(${c})` }}
      >
        인증
      </div>
    </div>
  );
};

export default GiftifyArt;
