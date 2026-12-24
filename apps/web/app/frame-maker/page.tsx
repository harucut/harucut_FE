import type { Metadata } from "next";
import { FrameMakerView } from "@/components/frame-maker/FrameMakerView";

export const metadata: Metadata = {
  title: "네컷 프레임 만들기 · 배경·스티커·글자 꾸미기 | 하루컷",
  description:
    "네컷사진 프레임을 브라우저에서 직접 만들 수 있어요. 배경색이나 사진을 깔고 스티커 30종과 글자, 내 사진을 올려 꾸민 뒤 그 프레임으로 바로 촬영해요. 무료 가입이 필요해요.",
  alternates: { canonical: "/frame-maker" },
};

export default function FrameMakerPage() {
  return <FrameMakerView />;
}
