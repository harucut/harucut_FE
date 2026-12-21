import { proxyRoute } from "@/app/api/client/_proxy";

/** 행사 합성 접수 + 결과 토큰 발급. 같은 키 재요청은 기존 job 과 새 토큰. 참가자 자격(X-Participant-Token). 쿠키는 넘기지 않는다(ADR-0007). */
export const POST = proxyRoute(
  "POST",
  "/api/participant/events/[eventId]/compose-jobs",
  { eventCredential: "participant" },
);
