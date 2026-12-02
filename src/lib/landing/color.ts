/** 배경 빛의 색 섞기. 장면마다 색 두 개를 갖고, 장면 사이의 위치에 따라 이웃 장면의 색과 섞는다 */

export type Rgb = readonly [number, number, number];
export type Palette = readonly [Rgb, Rgb];

export function hexToRgb(hex: string): Rgb {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) throw new Error(`색은 #rgb 나 #rrggbb 여야 한다: ${hex}`);
  const full = match[1].length === 3 ? [...match[1]].map((c) => c + c).join("") : match[1];
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToCss(color: Rgb): string {
  return `rgb(${color.map((v) => Math.round(v)).join(",")})`;
}

const smooth = (w: number) => w * w * (3 - 2 * w);

/**
 * palettes 는 장면 순서대로의 색 두 개씩이다. position 은 장면 번호이고 소수면 두 장면 사이다.
 * 이웃 사이는 smoothstep 으로 섞어 경계에서 색이 꺾이지 않게 한다. 범위 밖은 양 끝으로 자른다.
 */
export function blendPalettes(palettes: readonly Palette[], position: number): Palette {
  if (palettes.length === 0) throw new Error("섞을 색이 없다");
  const g = Math.max(0, Math.min(palettes.length - 1, Number.isFinite(position) ? position : 0));
  const a = Math.floor(g);
  const b = Math.min(palettes.length - 1, a + 1);
  const w = smooth(g - a);
  const mix = (k: 0 | 1): Rgb => {
    const from = palettes[a][k];
    const to = palettes[b][k];
    return [0, 1, 2].map((n) => from[n] + (to[n] - from[n]) * w) as unknown as Rgb;
  };
  return [mix(0), mix(1)];
}
