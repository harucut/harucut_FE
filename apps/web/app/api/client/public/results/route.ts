import { proxyRoute } from "@/app/api/client/_proxy";

/** 결과 상태·행사 테마 — 토큰은 Authorization 헤더로만 받는다. 결과 토큰(Authorization Bearer). 쿠키는 넘기지 않는다(ADR-0007). */
export const GET = proxyRoute("GET", "/api/public/results", {
  eventCredential: "result",
});
