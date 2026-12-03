import { describe, expect, it } from "vitest";
import { placeCiteCard } from "./citeCard";

const box = (left: number, top: number, w = 20, h = 20) => ({ left, top, right: left + w, bottom: top + h });

describe("placeCiteCard (출처 호버 카드 자리)", () => {
  const viewport = { width: 1280, height: 800 };

  it("위쪽에 자리가 있으면 칩 위에 띄운다", () => {
    expect(placeCiteCard(box(400, 500), viewport)).toEqual({ left: 400, bottom: 800 - 500 + 6 });
  });

  it("위쪽에 자리가 없으면 칩 아래에 띄운다", () => {
    expect(placeCiteCard(box(400, 100), viewport)).toEqual({ left: 400, top: 126 });
  });

  it("오른쪽 끝의 칩이면 카드가 화면 안에 들어오게 왼쪽으로 민다", () => {
    expect(placeCiteCard(box(1250, 500), viewport)?.left).toBe(1280 - 308);
  });

  it("창이 줄면 같은 칩에 대해 줄어든 화면 안의 자리를 다시 낸다", () => {
    const chip = box(971, 226);
    expect(placeCiteCard(chip, viewport)?.left).toBe(971);
    // 폭 360 에서는 카드 폭(300)과 여백 때문에 왼쪽 끝으로 붙는다
    expect(placeCiteCard({ ...chip, left: 122, right: 142 }, { width: 360, height: 300 })?.left).toBe(52);
    expect(placeCiteCard(box(10, 100), { width: 300, height: 300 })?.left).toBe(8);
  });

  it("칩이 대화창 밖으로 스크롤돼 가려지면 띄우지 않는다", () => {
    const clip = { left: 300, top: 200, right: 1000, bottom: 430 };
    expect(placeCiteCard(box(400, 170), viewport, clip)).toBeNull();
    expect(placeCiteCard(box(400, 440), viewport, clip)).toBeNull();
    expect(placeCiteCard(box(400, 300), viewport, clip)).not.toBeNull();
  });

  it("칩이 화면 밖이면 띄우지 않는다", () => {
    expect(placeCiteCard(box(400, 820), viewport)).toBeNull();
    expect(placeCiteCard(box(400, -40), viewport)).toBeNull();
  });
});
