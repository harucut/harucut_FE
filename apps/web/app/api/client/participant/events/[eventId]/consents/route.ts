import { proxyRoute } from "@/app/api/client/_proxy";

/** 참가 동의 기록 — 필수 항목을 모두 같은 버전으로 동의하면 ACTIVE. 참가자 자격(X-Participant-Token). 쿠키는 넘기지 않는다(ADR-0007). */
export const POST = proxyRoute("POST", "/api/participant/events/[eventId]/consents", {
  eventCredential: "participant",
});
