import { proxyRoute } from "@/app/api/client/_proxy";

/** BYOD 참가자 세션 발급 — RESTRICTED 로 시작한다. 자격 없음. 쿠키는 넘기지 않는다(ADR-0007). */
export const POST = proxyRoute("POST", "/api/public/events/[slug]/sessions", {
  eventCredential: "none",
});
