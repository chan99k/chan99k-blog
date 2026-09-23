/**
 * RFC 9562 UUIDv7. 시계와 난수를 인자로 받아 도메인을 순수하게 둔다.
 * 호출부(유스케이스)가 Date.now()와 crypto.getRandomValues(new Uint8Array(10))을 넘긴다.
 *
 * 앞 48비트가 ms라 문자열 정렬이 생성 시각 순서가 된다. 하위 프로젝트 2가
 * 레코드를 옮길 때 id만으로 시간순을 복원할 수 있게 v4 대신 v7을 쓴다 (D4).
 */
export function uuidv7(ms: number, random: Uint8Array): string {
  const b = new Uint8Array(16);
  // 48비트 ms는 32비트 비트연산 범위를 넘으므로 나눗셈으로 자른다
  let t = ms;
  for (let i = 5; i >= 0; i--) {
    b[i] = t % 256;
    t = Math.floor(t / 256);
  }
  b[6] = 0x70 | (random[0] & 0x0f); // version 7
  b[7] = random[1];
  b[8] = 0x80 | (random[2] & 0x3f); // variant 10
  for (let i = 0; i < 7; i++) b[9 + i] = random[3 + i];

  const hex = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
