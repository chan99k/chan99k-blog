import { describe, expect, it } from "vitest";
import { categoryHue } from "./categoryColor";

describe("categoryHue", () => {
  it("같은 이름은 항상 같은 색이고 0 이상 360 미만이다", () => {
    for (const name of ["infra", "backend", "frontend", "cs", "security", "retro", "", "한글 분류"]) {
      const hue = categoryHue(name);
      expect(hue, name).toBe(categoryHue(name));
      expect(hue, name).toBeGreaterThanOrEqual(0);
      expect(hue, name).toBeLessThan(360);
      expect(Number.isInteger(hue), name).toBe(true);
    }
  });

  it("지금의 여섯 분류는 서로 다른 색을 받는다", () => {
    const hues = ["infra", "backend", "frontend", "cs", "security", "retro"].map(categoryHue);
    expect(new Set(hues).size).toBe(6);
  });
});
