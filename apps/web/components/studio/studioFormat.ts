/**
 * 행사 쪽 화면(Studio · 관리자 · 초대 · 도입 문의)이 같이 쓰는 작은 순수 함수. 화면 코드가 없어 어디서든 가져다 쓴다.
 */

/**
 * 숫자 칸 값 → `min` 이상의 정수. 비었거나 정수가 아니면 undefined.
 * `type="number"` 는 `1e6` 같은 지수 표기도 받으므로 parseInt 가 아니라 Number 로 통째로 읽는다 —
 * parseInt 는 1 로 읽어 백만 원 계약이 1원, 500장 이용권이 5장이 된다(Codex #545 · #546).
 */
export function parseWholeNumber(text: string, min = 0): number | undefined {
  if (!text.trim()) return undefined;
  const n = Number(text);
  return Number.isSafeInteger(n) && n >= min ? n : undefined;
}
