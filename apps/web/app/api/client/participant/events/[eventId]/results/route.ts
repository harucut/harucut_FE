import { proxyRoute } from "@/app/api/client/_proxy";

/** 이 행사에서 만든 본인 결과 목록 — BYOD 만. 참가자 자격(X-Participant-Token). 쿠키는 넘기지 않는다(ADR-0007). */
export const GET = proxyRoute("GET", "/api/participant/events/[eventId]/results", {
  eventCredential: "participant",
});
