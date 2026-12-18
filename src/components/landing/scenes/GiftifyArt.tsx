import type { SceneArt } from "@/lib/landing/spec";
import { easeInOutCubic, easeOutBack, easeOutCubic } from "@/lib/landing/ease";
import { stagePhases } from "@/lib/landing/phases";
import { phase } from "@/lib/landing/progress";

/**
 * Giftify 장면의 그림. 장면 문법의 기준이다(C9K-419 결정 4). 벡터 일러스트 한 장이다(C9K-459 시안 A).
 * 매듭이 풀리고(a), 뚜껑이 스프링처럼 튀어 올라 상자 옆에 걸치고 입구에서 빛이 나고(b),
 * 맡은 모듈 셋(결제, 지갑, 인증)이 시차를 두고 솟는다(c). 편지지(d)는 무대가 그린다.
 *
 * 모습은 진행도 하나로 정해진다(시간 애니메이션 없음). 진행도 1(서버, 움직임 줄임, 폰)이면 다 열린 모습이다.
 * 움직임은 transform 과 opacity 뿐이고 색은 장면 색(--c1, --c2)과 팔레트 변수에서 온다.
 * SVG 의 id 는 이 장면이 페이지에 하나뿐이라 고정값이다.
 */
const ICONS: Record<string, string> = {
  결제: "M5 8h14a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2Zm-2 4h18M7 15h3",
  지갑: "M4 7h13a2 2 0 0 1 2 2v1M4 7v10a2 2 0 0 0 2 2h13v-4M4 7l11-3v3M15 12h5v3h-5a1.5 1.5 0 0 1 0-3Z",
  인증: "M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3Zm-3 9l2 2 4-4",
};
const ITEMS = [
  { label: "결제", x: -92, y: -168, r: -10 },
  { label: "지갑", x: 0, y: -214, r: 0 },
  { label: "인증", x: 92, y: -168, r: 10 },
];
// 반짝이: 상자 입구에서 퍼지는 방향, 거리, 크기. 고정값이라 서버와 브라우저가 같은 그림을 그린다
const SPARKS = [
  [-150, -60, 7], [-120, -130, 5], [-40, -150, 6], [40, -260, 5], [130, -120, 7], [150, -40, 5], [-70, -250, 4], [100, -230, 6],
] as const;

const GiftifyArt: SceneArt = ({ progress }) => {
  const { a, b, c } = stagePhases(progress);
  const untie = easeInOutCubic(a);
  const lid = easeOutBack(b, 1.4);
  const glow = easeOutCubic(phase(b, 0.3, 0.7));
  const burst = easeOutCubic(c);
  return (
    <div className="landing-art landing-gift" aria-hidden="true">
      <svg viewBox="0 0 320 360">
        <defs>
          <linearGradient id="giftify-front" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: "var(--c1)" }} />
            <stop offset="1" style={{ stopColor: "color-mix(in oklab, var(--c1) 78%, black)" }} />
          </linearGradient>
          <linearGradient id="giftify-side" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" style={{ stopColor: "color-mix(in oklab, var(--c1) 70%, black)" }} />
            <stop offset="1" style={{ stopColor: "color-mix(in oklab, var(--c1) 58%, black)" }} />
          </linearGradient>
          <linearGradient id="giftify-lid" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: "color-mix(in oklab, var(--c2) 85%, white)" }} />
            <stop offset="1" style={{ stopColor: "var(--c2)" }} />
          </linearGradient>
          <radialGradient id="giftify-glow" cx="0.5" cy="1" r="0.8">
            <stop offset="0" style={{ stopColor: "var(--c2)", stopOpacity: 0.9 }} />
            <stop offset="1" style={{ stopColor: "var(--c2)", stopOpacity: 0 }} />
          </radialGradient>
          <clipPath id="giftify-out">
            <path clipRule="evenodd" d="M-200 -200 H520 V560 H-200 Z M70 210 L210 210 L250 190 L250 330 L70 330 Z" />
          </clipPath>
        </defs>

        {/* 바닥 그림자 */}
        <ellipse cx="166" cy="322" rx={108 - 12 * lid} ry="12" fill="var(--text-primary)" opacity="0.10" />

        {/* 상자 안쪽과 입구의 빛 */}
        <path d="M70 210 L110 190 L250 190 L210 210 Z" fill="color-mix(in oklab, var(--c1) 45%, black)" />
        <path
          d="M60 210 L260 210 L230 40 L90 40 Z"
          fill="url(#giftify-glow)"
          opacity={glow * 0.55}
          style={{ transformOrigin: "160px 210px", transform: `scaleY(${0.4 + glow * 0.6})` }}
        />

        {/* 몸통: 앞면, 옆면, 리본 */}
        <path d="M70 210 L210 210 L210 314 Q210 320 204 320 L76 320 Q70 320 70 314 Z" fill="url(#giftify-front)" />
        <path d="M210 210 L250 190 L250 296 Q250 300 246 302 L210 320 Z" fill="url(#giftify-side)" />
        <rect x="131" y="210" width="18" height="110" fill="var(--gift-ribbon)" opacity="0.95" />
        <path d="M226 202 L236 197 L236 307 L226 312 Z" fill="var(--gift-ribbon)" opacity="0.8" />
        <path d="M70 214 L210 214" stroke="white" strokeOpacity="0.25" strokeWidth="2" />

        {/* 뚜껑: 뒤 모서리를 축으로 튀어 오른다 */}
        <g style={{ transform: `translate(${lid * 64}px, ${lid * -24}px) rotate(${lid * 32}deg)`, transformOrigin: "262px 190px" }}>
          <path d="M60 192 L100 172 L262 172 L222 192 Z" fill="url(#giftify-lid)" />
          <path d="M60 192 L222 192 L222 218 Q222 222 218 222 L64 222 Q60 222 60 218 Z" fill="var(--c2)" />
          <path d="M222 192 L262 172 L262 198 L222 222 Z" fill="color-mix(in oklab, var(--c2) 72%, black)" />
          <rect x="131" y="192" width="18" height="30" fill="var(--gift-ribbon)" opacity="0.95" />
          <path d="M131 192 L171 172 L189 172 L149 192 Z" fill="var(--gift-ribbon)" />
          <path d="M100 182 L240 182" stroke="var(--gift-ribbon)" strokeOpacity="0.6" strokeWidth="10" opacity={1 - untie} />
        </g>

        {/* 매듭: 고리 둘이 풀리며 날아가고 끈 꼬리가 떨어진다 */}
        <g opacity={1 - untie} style={{ transform: `translate(${untie * -30}px, ${untie * -60}px) rotate(${untie * -40}deg)`, transformOrigin: "160px 176px" }}>
          <path d="M160 176 C 130 140, 104 162, 124 178 C 136 186, 150 182, 160 176 Z" fill="var(--gift-ribbon)" stroke="var(--gift-ribbon-edge)" strokeWidth="2" />
        </g>
        <g opacity={1 - untie} style={{ transform: `translate(${untie * 34}px, ${untie * -50}px) rotate(${untie * 46}deg)`, transformOrigin: "160px 176px" }}>
          <path d="M160 176 C 190 140, 216 162, 196 178 C 184 186, 170 182, 160 176 Z" fill="var(--gift-ribbon)" stroke="var(--gift-ribbon-edge)" strokeWidth="2" />
        </g>
        <g opacity={1 - untie} style={{ transform: `translateY(${untie * 40}px)` }}>
          <path d="M156 180 Q148 196 140 208 M164 180 Q174 196 182 206" stroke="var(--gift-ribbon)" strokeWidth="6" strokeLinecap="round" fill="none" />
          <circle cx="160" cy="177" r="8" fill="var(--gift-ribbon)" stroke="var(--gift-ribbon-edge)" strokeWidth="2" />
        </g>

        {/* 솟는 선물. 상자 몸통 영역을 잘라 내(clipPath) 상자 안에 있을 때는 보이지 않는다 */}
        <g clipPath="url(#giftify-out)">
        {ITEMS.map((item, i) => {
          const t = phase(c, i * 0.14, 0.72);
          const e = easeOutBack(t, 1.6);
          const o = easeOutCubic(phase(t, 0, 0.35));
          return (
            <g
              key={item.label}
              opacity={o}
              style={{ transform: `translate(${160 + item.x * e}px, ${236 + item.y * e}px) rotate(${item.r * e}deg)` }}
            >
              <rect x="-30" y="-30" width="60" height="60" rx="16" fill="var(--bg-surface)" stroke="color-mix(in oklab, var(--c1) 55%, var(--border))" strokeWidth="1.5" />
              <rect x="-30" y="22" width="60" height="8" rx="4" fill="var(--text-primary)" opacity="0.06" />
              <path d={ICONS[item.label]} transform="translate(-14 -16) scale(1.17)" fill="none" stroke="var(--c1)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              <text y="50" textAnchor="middle" fill="var(--text-primary)" className="landing-gift-label">
                {item.label}
              </text>
            </g>
          );
        })}
        </g>

        {/* 반짝이 */}
        {SPARKS.map(([dx, dy, s], i) => {
          const t = easeOutCubic(phase(c, 0.05 + (i % 4) * 0.06, 0.6));
          const size = s * (0.4 + 0.6 * Math.sin(Math.PI * Math.min(1, t * 1.1)) + 0.5 * t);
          return (
            <path
              key={i}
              d={`M0 ${-size} L${size * 0.28} ${-size * 0.28} L${size} 0 L${size * 0.28} ${size * 0.28} L0 ${size} L${-size * 0.28} ${size * 0.28} L${-size} 0 L${-size * 0.28} ${-size * 0.28} Z`}
              fill={i % 2 ? "var(--c2)" : "var(--c1)"}
              opacity={t * 0.9}
              style={{ transform: `translate(${160 + dx * burst}px, ${200 + dy * burst}px) rotate(${t * 90}deg)` }}
            />
          );
        })}
      </svg>
    </div>
  );
};

export default GiftifyArt;
