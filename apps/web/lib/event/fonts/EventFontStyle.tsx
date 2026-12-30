"use client";

import { Suspense, type ComponentType } from "react";
import dynamic from "next/dynamic";

/*
  행사 테마 글꼴(ADR-0008 §5). next/font 가 빌드 때 받아 같은 오리진(/_next/static)으로 낸다 — Pretendard 와
  같은 이유로 서드파티 CDN 을 쓰지 않는다(app/layout.tsx).

  글꼴 하나의 @font-face 만 백 개가 넘는다(한글 조각). 셋을 정적으로 import 하면 기본 서체를 쓰는 행사도 그 CSS 를
  다 받을 때까지 첫 화면이 막힌다. 그래서 글꼴마다 따로 두고 고른 것만 받는다. 서버가 테마를 아는 첫 화면(/e)은
  next/dynamic 이 그 글꼴의 스타일시트를 HTML 에 함께 싣는다.
*/
const FONT_STYLES: Record<string, ComponentType> = {
  NANUM_MYEONGJO: dynamic(() => import("@/lib/event/fonts/NanumMyeongjo")),
  GOWUN_DODUM: dynamic(() => import("@/lib/event/fonts/GowunDodum")),
  BLACK_HAN_SANS: dynamic(() => import("@/lib/event/fonts/BlackHanSans")),
};

/**
 * 고른 글꼴을 `EVENT_FONT_CLASS` 를 붙인 요소에 입힌다. SYSTEM(서버 기본값)·PRETENDARD·모르는 이름은 하루컷 기본
 * 서체다 — 테마 없는 행사가 지금 모양을 지키게 한다. 받는 동안에도 화면은 기본 서체로 먼저 나온다.
 */
export function EventFontStyle({ font }: { font?: string | null }) {
  const FontStyle = font && Object.hasOwn(FONT_STYLES, font) ? FONT_STYLES[font] : null;
  return FontStyle ? (
    <Suspense fallback={null}>
      <FontStyle />
    </Suspense>
  ) : null;
}
