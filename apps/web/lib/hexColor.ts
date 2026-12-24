/**
 * 색 값을 편집기 스토어가 저장하는 꼴('#' 없는 소문자 6자리)로 맞춘다.
 * 3자리는 두 번씩 늘리고, 모자라면 0 으로 채우고, 16진수가 아닌 글자는 버린다. 비었으면 검정(000000)이다.
 *
 * `lib/themeBackground.ts` 의 `normalizeHexColor` 와 다르다 — 그쪽은 '#' 을 붙이고 못 읽으면 대체색을 준다.
 */
export function toStoredHexColor(input?: string) {
  const cleaned = (input ?? "").trim().replace(/^#/, "");
  const hex = cleaned.replace(/[^0-9a-fA-F]/g, "").slice(0, 6).toLowerCase();
  if (hex.length === 3) {
    return hex
      .split("")
      .map((c) => `${c}${c}`)
      .join("");
  }
  return hex.padEnd(6, "0");
}
