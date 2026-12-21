import { proxyRoute } from "@/app/api/client/_proxy";

/** 촬영 입력 업로드 의도(CAPTURE_INPUT 전용). 참가자 자격(X-Participant-Token). 쿠키는 넘기지 않는다(ADR-0007). */
export const POST = proxyRoute(
  "POST",
  "/api/participant/events/[eventId]/upload-intents",
  { eventCredential: "participant" },
);
