import { proxyRoute } from "@/app/api/client/_proxy";

/** 삭제 요청. 사진함 · 참가자 재방문 목록 · 결과 링크에서 바로 빠진다. */
export const DELETE = proxyRoute(
  "DELETE",
  "/api/auth/events/[eventId]/photos/[photoId]",
);
