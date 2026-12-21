import { proxyRoute } from "@/app/api/client/_proxy";

/** 새 촬영 회차 — 경험 버전은 서버가 부여한다. 참가자 자격(X-Participant-Token). 쿠키는 넘기지 않는다(ADR-0007). */
export const POST = proxyRoute(
  "POST",
  "/api/participant/events/[eventId]/capture-runs",
  { eventCredential: "participant" },
);
