import { describe, expect, it } from "vitest";
import { blendPalettes, hexToRgb, rgbToCss, type Palette } from "./color";

const red: Palette = [hexToRgb("#ff0000"), hexToRgb("#880000")];
const blue: Palette = [hexToRgb("#0000ff"), hexToRgb("#000088")];

describe("hexToRgb", () => {
  it("6자리와 3자리를 읽는다", () => {
    expect(hexToRgb("#FF7A59")).toEqual([255, 122, 89]);
    expect(hexToRgb("#fa0")).toEqual([255, 170, 0]);
  });
  it("잘못된 색은 던진다. 조용히 검은색이 되지 않는다", () => {
    expect(() => hexToRgb("orange")).toThrow();
  });
});

describe("blendPalettes", () => {
  it("정수 위치에서는 그 장면의 색이다", () => {
    expect(blendPalettes([red, blue], 0)).toEqual(red);
    expect(blendPalettes([red, blue], 1)).toEqual(blue);
  });
  it("사이에서는 두 장면의 색을 섞는다", () => {
    const [first] = blendPalettes([red, blue], 0.5);
    expect(first[0]).toBeCloseTo(127.5, 5);
    expect(first[2]).toBeCloseTo(127.5, 5);
  });
  it("범위 밖과 NaN 은 양 끝으로 자른다", () => {
    expect(blendPalettes([red, blue], -3)).toEqual(red);
    expect(blendPalettes([red, blue], 9)).toEqual(blue);
    expect(blendPalettes([red, blue], Number.NaN)).toEqual(red);
  });
  it("장면이 하나여도 된다", () => {
    expect(blendPalettes([red], 0.7)).toEqual(red);
  });
  it("css 문자열로 바꾼다", () => {
    expect(rgbToCss([1.4, 2.6, 3])).toBe("rgb(1,3,3)");
  });
});
