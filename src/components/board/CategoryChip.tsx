import type { CSSProperties } from "react";
import { categoryLabel } from "@/components/editor/categories";
import { categoryHue } from "@/lib/categoryColor";

/**
 * 분류 칩. 화면에는 한글 이름을 적고(이름표는 editor/categories.ts 한 곳에 있다), 색은 분류의
 * 키에서 나온다(src/lib/categoryColor.ts). 이름표를 바꿔도 색은 그대로다.
 */
export default function CategoryChip({ category }: { category: string }) {
  return (
    <span className="category-chip" style={{ "--chip-hue": categoryHue(category) } as CSSProperties}>
      {categoryLabel(category)}
    </span>
  );
}
