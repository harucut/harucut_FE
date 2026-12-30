import { Gowun_Dodum } from "next/font/google";
import { eventFontRule } from "@/lib/event/fonts/eventFontRule";

const gowunDodum = Gowun_Dodum({ weight: "400", preload: false, display: "swap" });

/** 고운돋움. EventFontStyle 만 동적으로 부른다 — 정적으로 import 하면 글꼴 CSS 가 그 화면의 렌더를 막는다. */
export default function GowunDodum() {
  return <style>{eventFontRule(gowunDodum.style)}</style>;
}
