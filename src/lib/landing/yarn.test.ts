import { describe, expect, it } from "vitest";
import { drawnLength, flatten, makeYarnPoints, pathD, reachTable, seededRandom, type Sample, type YarnLayout } from "./yarn";

/** 길이 1 당 y 가 1 씩 변하는 꺾은선으로 표본을 만든다. 되돌아가는 구간을 직접 쓴다 */
function polyline(ys: number[]): { samples: Sample[]; total: number } {
  const samples: Sample[] = [{ y: ys[0], len: 0 }];
  let len = 0;
  for (let i = 1; i < ys.length; i++) {
    const from = ys[i - 1];
    const to = ys[i];
    const steps = Math.abs(to - from);
    for (let s = 1; s <= steps; s++) {
      len += 1;
      samples.push({ y: from + ((to - from) * s) / steps, len });
    }
  }
  return { samples, total: len };
}

describe("reachTable 과 drawnLength", () => {
  // 0 에서 300 까지 내려가고, 200 까지 되돌아 올라가고, 다시 500 까지 내려간다
  const { samples, total } = polyline([0, 300, 200, 500]);
  const STEP = 10;
  const table = reachTable(samples, total, STEP);

  it("표는 줄어들지 않는다", () => {
    for (let k = 1; k < table.length; k++) expect(table[k]).toBeGreaterThanOrEqual(table[k - 1]);
  });

  it("되돌아가는 구간이 있어도 처음 그 높이에 닿는 길이를 준다", () => {
    // 높이 280 에 처음 닿는 곳은 길이 280. 되돌아간 구간(길이 300 이후)의 낮은 y 에 속지 않는다
    const length = drawnLength(table, STEP, total, 280);
    expect(length).toBeGreaterThan(260);
    expect(length).toBeLessThanOrEqual(290);
  });

  it("되돌아가는 구간 한가운데의 높이에서 실이 끊기거나 줄지 않는다", () => {
    // 높이 250 은 되돌아오는 구간에서도 지나가지만, 이미 300 에 닿았으니 그 길이를 넘어서도 그려져 있다
    const afterPeak = drawnLength(table, STEP, total, 310);
    expect(afterPeak).toBeGreaterThan(300);
    // y 를 그대로 찾았다면 (y=250 인 길이 350 근처 표본이 걸려) 이 값보다 훨씬 짧게 나왔을 것이다
    expect(drawnLength(table, STEP, total, 310)).toBeGreaterThanOrEqual(drawnLength(table, STEP, total, 299));
  });

  it("높이가 늘면 길이는 줄지 않는다", () => {
    let prev = -1;
    for (let y = -50; y <= 600; y += 7) {
      const length = drawnLength(table, STEP, total, y);
      expect(length).toBeGreaterThanOrEqual(prev);
      prev = length;
    }
  });

  it("맨 위 밖에서는 0, 끝을 넘으면 전체 길이다", () => {
    expect(drawnLength(table, STEP, total, -100)).toBe(0);
    expect(drawnLength(table, STEP, total, 10_000)).toBe(total);
  });

  it("같은 높이에는 늘 같은 길이다. 스크롤을 올렸다 내려도 같다", () => {
    const a = drawnLength(table, STEP, total, 350);
    drawnLength(table, STEP, total, 100);
    expect(drawnLength(table, STEP, total, 350)).toBe(a);
  });
});

describe("flatten 과 pathD", () => {
  const pts = [
    { x: 0, y: 0 },
    { x: 50, y: 100 },
    { x: 20, y: 60 },
    { x: 80, y: 300 },
  ];
  it("표본의 길이는 늘기만 하고 마지막이 전체 길이다", () => {
    const { samples, total } = flatten(pts);
    expect(samples[0].len).toBe(0);
    for (let i = 1; i < samples.length; i++) expect(samples[i].len).toBeGreaterThanOrEqual(samples[i - 1].len);
    expect(samples[samples.length - 1].len).toBeCloseTo(total, 6);
    expect(total).toBeGreaterThan(300);
  });
  it("경로 문자열은 점 하나당 C 하나다", () => {
    expect(pathD(pts).match(/C/g)).toHaveLength(pts.length - 1);
    expect(pathD([])).toBe("");
  });
});

describe("makeYarnPoints", () => {
  const layout: YarnLayout = {
    width: 1000,
    height: 6000,
    viewportHeight: 800,
    sections: [
      { kind: "scene", top: 0, height: 2000 },
      {
        kind: "cards",
        top: 2000,
        height: 1600,
        cards: [
          { left: 100, top: 2200, width: 400, height: 300 },
          { left: 500, top: 2800, width: 400, height: 300 },
        ],
      },
      { kind: "outro", top: 3600, height: 800 },
    ],
  };

  it("같은 입력이면 같은 점을 준다", () => {
    expect(makeYarnPoints(layout)).toEqual(makeYarnPoints(layout));
  });

  it("위로 되돌아가는 구간(꼬임)이 있다. 그리는 쪽의 시험 입력이 된다", () => {
    const pts = makeYarnPoints(layout);
    expect(pts.some((p, i) => i > 0 && p.y < pts[i - 1].y)).toBe(true);
  });

  it("꼬임이 있어도 표와 길이 계산이 끊기지 않는다", () => {
    const pts = makeYarnPoints(layout);
    const { samples, total } = flatten(pts);
    const table = reachTable(samples, total, 10);
    let prev = 0;
    const maxY = Math.max(...samples.map((x) => x.y));
    for (let y = 0; y <= maxY + 1; y += 25) {
      const length = drawnLength(table, 10, total, y);
      expect(length).toBeGreaterThanOrEqual(prev);
      prev = length;
    }
    expect(drawnLength(table, 10, total, maxY + 1)).toBe(total);
  });

  it("구획이 없어도 점을 준다", () => {
    expect(makeYarnPoints({ ...layout, sections: [] })).toHaveLength(2);
  });

  it("seededRandom 은 0 이상 1 미만이다", () => {
    const r = seededRandom(3);
    for (let i = 0; i < 50; i++) {
      const v = r();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});
