import { describe, expect, it } from "vitest";
import { activeSceneIndex, phase, sceneProgress, scenePosition } from "./progress";

const box = { top: 1000, height: 2600 }; // 화면 높이 1000 의 2.6 배

describe("sceneProgress", () => {
  it("영역 맨 위가 화면 맨 위에 닿을 때 0 이고 맨 아래가 닿을 때 1 이다", () => {
    expect(sceneProgress(box, 1000, 1000)).toBe(0);
    expect(sceneProgress(box, 1000 + 1600, 1000)).toBe(1);
    expect(sceneProgress(box, 1800, 1000)).toBeCloseTo(0.5, 5);
  });

  it("영역 밖에서는 0 과 1 로 잘린다", () => {
    expect(sceneProgress(box, 0, 1000)).toBe(0);
    expect(sceneProgress(box, 99999, 1000)).toBe(1);
  });

  it("영역이 화면보다 짧으면 늘 1 이다. 펼친 모습에서도 내용이 보인다", () => {
    expect(sceneProgress({ top: 0, height: 700 }, 0, 1000)).toBe(1);
    expect(sceneProgress({ top: 0, height: 1000 }, 0, 1000)).toBe(1);
  });
});

describe("phase", () => {
  it("구간 앞에서 0, 구간 뒤에서 1, 안에서는 선형이다", () => {
    expect(phase(0.1, 0.2, 0.4)).toBe(0);
    expect(phase(0.4, 0.2, 0.4)).toBeCloseTo(0.5, 5);
    expect(phase(0.9, 0.2, 0.4)).toBe(1);
  });
  it("길이가 0 이어도 NaN 이 나오지 않는다", () => {
    expect(phase(0.5, 0.5, 0)).toBe(1);
    expect(phase(0.4, 0.5, 0)).toBe(0);
  });
});

describe("activeSceneIndex", () => {
  const boxes = [
    { top: 0, height: 100 },
    { top: 100, height: 100 },
  ];
  it("가운데가 걸린 장면의 번호를 준다", () => {
    expect(activeSceneIndex(boxes, 50)).toBe(0);
    expect(activeSceneIndex(boxes, 100)).toBe(1);
    expect(activeSceneIndex(boxes, 250)).toBe(-1);
  });
});

describe("scenePosition", () => {
  const boxes = [
    { top: 0, height: 100 },
    { top: 100, height: 100 },
    { top: 200, height: 100 },
  ];
  it("장면의 가운데에서 정수이고 사이에서는 소수다", () => {
    expect(scenePosition(boxes, 50)).toBeCloseTo(0, 5);
    expect(scenePosition(boxes, 150)).toBeCloseTo(1, 5);
    expect(scenePosition(boxes, 100)).toBeCloseTo(0.5, 5);
  });
  it("양 끝 밖에서는 범위로 잘린다", () => {
    expect(scenePosition(boxes, -50)).toBe(0);
    expect(scenePosition(boxes, 900)).toBe(2);
    expect(scenePosition([], 10)).toBe(0);
  });
});
