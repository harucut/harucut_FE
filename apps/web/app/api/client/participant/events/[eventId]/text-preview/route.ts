import { proxyRoute } from "@/app/api/client/_proxy";

/** 자유 문구 미리보기(D06) — 최종 합성과 같은 서버 렌더 PNG. 참가자 자격(X-Participant-Token). 쿠키는 넘기지 않는다(ADR-0007). */
export const POST = proxyRoute(
  "POST",
  "/api/participant/events/[eventId]/text-preview",
  { eventCredential: "participant" },
);
