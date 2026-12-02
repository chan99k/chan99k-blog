/**
 * 분류 칩의 색상(hue). 분류 이름을 해싱해 정한다(C9K-398 정정).
 * 이름에서 색이 나오므로 분류를 더해도 색 표를 고칠 일이 없다. 대신 해시라서 두 분류가
 * 가까운 색이 될 수 있다. 칩에는 항상 이름이 함께 적히므로 색만으로 구분하지 않는다.
 */
export function categoryHue(name: string): number {
  // FNV-1a. 짧은 영문 이름 몇 개를 360 칸에 고르게 흩는 데는 이것으로 충분하다
  let hash = 2166136261;
  for (const char of name) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  // 아래 8비트는 마지막 글자에 끌려 비슷한 이름끼리 뭉친다. 그 위쪽 비트를 쓴다
  return (hash >>> 8) % 360;
}
