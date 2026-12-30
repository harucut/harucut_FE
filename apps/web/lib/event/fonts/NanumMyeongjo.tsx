import { Nanum_Myeongjo } from "next/font/google";
import { eventFontRule } from "@/lib/event/fonts/eventFontRule";

const nanumMyeongjo = Nanum_Myeongjo({ weight: ["400", "700", "800"], preload: false, display: "swap" });

/** 나눔명조. EventFontStyle 만 동적으로 부른다 — 정적으로 import 하면 글꼴 CSS 가 그 화면의 렌더를 막는다. */
export default function NanumMyeongjo() {
  return <style>{eventFontRule(nanumMyeongjo.style)}</style>;
}
