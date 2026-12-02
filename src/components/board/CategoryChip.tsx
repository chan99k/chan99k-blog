import type { CSSProperties } from "react";
import { categoryHue } from "@/lib/categoryColor";

/** 분류 칩. 색은 이름에서 나온다(src/lib/categoryColor.ts). 이름을 항상 함께 적는다 */
export default function CategoryChip({ category }: { category: string }) {
  return (
    <span className="category-chip" style={{ "--chip-hue": categoryHue(category) } as CSSProperties}>
      {category}
    </span>
  );
}
