/**
 * 실(스크롤을 따라 내려가는 한 가닥 선)의 계산. 점을 만드는 쪽(makeYarnPoints)과 그리는 쪽
 * (pathD, flatten, reachTable, drawnLength)을 나눈다. 점은 지나갈 곳의 목록일 뿐이라, 그리는 쪽은
 * 어떤 점 목록이든 받는다. DOM 을 읽지 않는다.
 */

export type Pt = { x: number; y: number };
export type Rect = { left: number; top: number; width: number; height: number };

/** 한 구획. kind 에 따라 실이 지나가는 모양이 다르다. cards 는 구획 안 카드들의 문서 좌표다 */
export type YarnSection =
  | { kind: "scene"; top: number; height: number }
  | { kind: "cards"; top: number; height: number; cards: Rect[] }
  | { kind: "outro"; top: number; height: number };

export type YarnLayout = { width: number; height: number; viewportHeight: number; sections: YarnSection[] };

/** 같은 입력이면 같은 모양이 나오게 하는 정해진 난수. 다시 그려도 실이 바뀌지 않는다 */
export function seededRandom(seed = 1): () => number {
  let n = seed;
  return () => {
    n += 1;
    const v = Math.sin(n * 12.9898) * 43758.5453;
    return v - Math.floor(v);
  };
}

/**
 * 지나갈 점을 만든다. 장면 안에서는 좌우로 흔들고 가끔 한 번 꼬고, 카드 구획에서는 카드의
 * 위쪽과 안쪽을 지나가 카드 뒤로 꿰이게 하고, 끝에서는 화면 아래로 빠져나간다.
 * 꼬임은 y 가 줄어드는 구간을 만든다. 그리는 쪽이 이를 견뎌야 한다.
 */
export function makeYarnPoints(layout: YarnLayout, random: () => number = seededRandom()): Pt[] {
  const { width: W, height: H, viewportHeight: vh, sections } = layout;
  const cx = W / 2;
  const pts: Pt[] = [];
  let side = 1;

  const loop = (x: number, y: number, r: number) => {
    pts.push({ x, y }, { x: x + r, y: y + r }, { x, y: y + 2 * r }, { x: x - r, y: y + r }, { x: x + r * 0.25, y: y + r * 0.1 });
  };
  const wobble = (from: number, to: number) => {
    let k = 0;
    for (let y = from; y < to; y += vh * (0.34 + random() * 0.18)) {
      const x = cx + side * W * (0.08 + random() * 0.2);
      if (k % 3 === 1 && y + 120 < to) {
        loop(x, y, 30 + random() * 18);
        y += 70;
      } else {
        pts.push({ x, y });
      }
      side = -side;
      k += 1;
    }
  };

  if (sections.length === 0) return [{ x: cx, y: 0 }, { x: cx, y: H }];
  pts.push({ x: cx, y: sections[0].top + vh * 0.1 });

  for (const section of sections) {
    if (section.kind === "cards") {
      for (const card of section.cards) {
        const a = 0.15 + random() * 0.7;
        pts.push({ x: card.left + card.width * a, y: card.top - 36 });
        pts.push({ x: card.left + card.width * (1 - a), y: card.top + card.height * 0.6 });
      }
      pts.push({ x: cx + side * W * 0.18, y: section.top + section.height - 60 });
    } else if (section.kind === "outro") {
      const t = section.top;
      pts.push({ x: W * 0.72, y: t + 50 });
      loop(W * 0.84, t + section.height * 0.3, 34);
      pts.push({ x: W * 0.9, y: t + section.height * 0.62 });
      pts.push({ x: W * 0.62, y: H - 60 });
      pts.push({ x: W * 0.48, y: H + 40 });
    } else {
      wobble(section.top + vh * 0.35, section.top + section.height - vh * 0.15);
    }
  }
  return pts;
}

/** Catmull-Rom 곡선을 3차 베지어 경로 문자열로 바꾼다 */
export function pathD(points: readonly Pt[]): string {
  if (points.length === 0) return "";
  let d = `M${points[0].x.toFixed(1)},${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const [c1, c2, p2] = bezierSegment(points, i);
    d += ` C${c1.x.toFixed(1)},${c1.y.toFixed(1)} ${c2.x.toFixed(1)},${c2.y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  return d;
}

function bezierSegment(points: readonly Pt[], i: number): [Pt, Pt, Pt] {
  const p0 = points[Math.max(0, i - 1)];
  const p1 = points[i];
  const p2 = points[i + 1];
  const p3 = points[Math.min(points.length - 1, i + 2)];
  return [
    { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 },
    { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 },
    p2,
  ];
}

/** 곡선 위의 표본. len 은 시작에서 여기까지의 길이다 */
export type Sample = { y: number; len: number };

/** pathD 와 같은 곡선을 선분으로 잘게 잘라 표본을 만든다. 길이는 이 선분들의 합이다 */
export function flatten(points: readonly Pt[], perSegment = 14): { samples: Sample[]; total: number } {
  if (points.length === 0) return { samples: [], total: 0 };
  const samples: Sample[] = [{ y: points[0].y, len: 0 }];
  let prev = points[0];
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const [c1, c2, p2] = bezierSegment(points, i);
    const p1 = points[i];
    for (let s = 1; s <= perSegment; s++) {
      const t = s / perSegment;
      const u = 1 - t;
      const x = u * u * u * p1.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p2.x;
      const y = u * u * u * p1.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p2.y;
      total += Math.hypot(x - prev.x, y - prev.y);
      prev = { x, y };
      samples.push({ y, len: total });
    }
  }
  return { samples, total };
}

/**
 * 길이별로 "여기까지 오며 가장 아래였던 높이"를 적어 둔 표. table[k] 는 길이 k*step 까지의 최댓값이다.
 * 실이 위로 되돌아가는 구간에서는 y 가 줄어든다. 표 없이 y 로 길이를 찾으면 줄어든 y 에서
 * 엉뚱한 길이가 나와 실이 끊긴다(시안에서 고친 버그). 이 표는 늘기만 한다.
 */
export function reachTable(samples: readonly Sample[], total: number, step: number): number[] {
  const size = Math.max(1, Math.ceil(total / step) + 1);
  const table = new Array<number>(size).fill(-Infinity);
  for (const sample of samples) {
    const k = Math.min(size - 1, Math.floor(sample.len / step));
    table[k] = Math.max(table[k], sample.y);
  }
  let running = -Infinity;
  for (let k = 0; k < size; k++) {
    running = Math.max(running, table[k]);
    table[k] = running;
  }
  return table;
}

/**
 * 화면 아래 끝이 y 에 닿았을 때 실을 얼마나 그릴지(길이). 표가 늘기만 하므로 이분 탐색이 맞고,
 * 결과는 늘 시작에서 이어진 앞부분의 길이라 끊기지 않는다. 같은 y 에는 늘 같은 길이를 준다.
 */
export function drawnLength(table: readonly number[], step: number, total: number, y: number): number {
  let lo = 0;
  let hi = table.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (table[mid] <= y) lo = mid + 1;
    else hi = mid;
  }
  return Math.min(total, lo * step);
}
