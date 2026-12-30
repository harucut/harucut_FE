import type { Metadata } from "next";
import { SharedPhotoUnavailable } from "@/components/share/SharedPhotoView";

/**
 * 404 화면의 메타데이터는 page 가 아니라 이 파일에서 읽는다. 없으면 루트의 하루컷 소개 그림이 미리보기에 뜬다 —
 * 닫힌 링크인데 사진이 있는 줄 안다.
 */
export const metadata: Metadata = {
  title: "하루컷",
  description: null,
  openGraph: null,
  twitter: null,
  robots: { index: false, follow: false },
};

/** 닫힌 공유 링크(사진 삭제·보관 기간 지남·없는 주소). 이유는 가르지 않는다 — 백엔드도 가르지 않는다. */
export default function SharedPhotoNotFound() {
  return <SharedPhotoUnavailable closed />;
}
