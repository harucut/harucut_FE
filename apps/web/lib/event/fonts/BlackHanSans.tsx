import { Black_Han_Sans } from "next/font/google";
import { eventFontRule } from "@/lib/event/fonts/eventFontRule";

const blackHanSans = Black_Han_Sans({ weight: "400", preload: false, display: "swap" });

/** 검은고딕. EventFontStyle 만 동적으로 부른다 — 정적으로 import 하면 글꼴 CSS 가 그 화면의 렌더를 막는다. */
export default function BlackHanSans() {
  return <style>{eventFontRule(blackHanSans.style)}</style>;
}
