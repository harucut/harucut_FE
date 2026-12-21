import { proxyRoute } from "@/app/api/client/_proxy";

/** 행사 참가 정보(공개). 게시 전·보관 종료는 404. 자격 없음. 쿠키는 넘기지 않는다(ADR-0007). */
export const GET = proxyRoute("GET", "/api/public/events/[slug]", {
  eventCredential: "none",
});
