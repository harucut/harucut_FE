/** 행사 글꼴로 칠할 요소에 붙이는 표시. 고른 글꼴이 없으면 규칙도 없어 기본 서체 그대로다. */
export const EVENT_FONT_CLASS = "ev-font";

/**
 * 표시를 붙인 요소에 거는 규칙. next/font 의 className 과 같은 내용이다 — 레이어 밖이라 굵기도 Tailwind 를 이긴다
 * (한 굵기뿐인 글꼴을 억지로 두껍게 그리지 않는다).
 */
export function eventFontRule(style: { fontFamily: string; fontWeight?: number; fontStyle?: string }): string {
  return `.${EVENT_FONT_CLASS}{font-family:${style.fontFamily}${style.fontWeight ? `;font-weight:${style.fontWeight}` : ""}${
    style.fontStyle ? `;font-style:${style.fontStyle}` : ""
  }}`;
}
