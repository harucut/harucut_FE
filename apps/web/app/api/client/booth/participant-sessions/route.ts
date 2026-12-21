import { proxyRoute } from "@/app/api/client/_proxy";

/** 다음 손님 — 새 참가자 세션(RESTRICTED). 부스 기기 자격(X-Booth-Token). 쿠키는 넘기지 않는다(ADR-0007). */
export const POST = proxyRoute("POST", "/api/booth/participant-sessions", {
  eventCredential: "booth",
});
