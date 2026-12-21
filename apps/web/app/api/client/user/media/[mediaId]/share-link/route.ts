import { proxyRoute } from "@/app/api/client/_proxy";

/** 사진 공유 링크 토큰 — 같은 사진이면 같은 토큰이다(lib/userMediaApi.ts 의 createMediaShareLink). 본문은 없다. */
export const POST = proxyRoute("POST", "/api/auth/user/media/[mediaId]/share-link", {
  forwardBody: false,
});
