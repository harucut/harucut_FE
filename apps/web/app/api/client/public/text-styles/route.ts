import { proxyRoute } from "@/app/api/client/_proxy";

/** 자유 문구 글꼴 목록(공개, D06). 자격 없음. 쿠키는 넘기지 않는다(ADR-0007). */
export const GET = proxyRoute("GET", "/api/public/text-styles", {
  eventCredential: "none",
});
