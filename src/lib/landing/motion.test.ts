import { describe, expect, it } from "vitest";
import { frameAt, isLottieDoc } from "./motion";

const doc = { v: "5.12.0", ip: 0, op: 121, w: 640, h: 720, layers: [{ ty: 4, ks: {} }] };

describe("frameAt", () => {
  it("진행도 0 은 첫 프레임, 1 은 마지막 프레임이다", () => {
    expect(frameAt(0, doc)).toBe(0);
    expect(frameAt(1, doc)).toBe(120);
    expect(frameAt(0.5, doc)).toBe(60);
  });

  it("범위 밖 진행도는 끝으로 묶는다", () => {
    expect(frameAt(-1, doc)).toBe(0);
    expect(frameAt(2, doc)).toBe(120);
    expect(frameAt(Number.NaN, doc)).toBe(0);
  });

  it("ip 가 0 이 아니어도 그 구간 안에서 움직인다", () => {
    expect(frameAt(0, { ip: 10, op: 31 })).toBe(10);
    expect(frameAt(1, { ip: 10, op: 31 })).toBe(30);
  });
});

describe("isLottieDoc", () => {
  it("필수 필드가 있는 문서를 받는다", () => {
    expect(isLottieDoc(doc)).toBe(true);
  });

  it.each([
    ["null", null],
    ["배열", []],
    ["layers 없음", { ...doc, layers: undefined }],
    ["op 가 ip 이하", { ...doc, op: 0 }],
    ["숫자가 아닌 w", { ...doc, w: "640" }],
  ])("%s 는 거절한다", (_, value) => {
    expect(isLottieDoc(value)).toBe(false);
  });

  it("표현식이 든 문서는 가벼운 재생기가 돌리지 못해 거절한다", () => {
    expect(isLottieDoc({ ...doc, layers: [{ ks: { p: { a: 0, k: [0, 0], x: "var $bm_rt = time;" } } }] })).toBe(false);
  });
});
