import { proxyRoute } from "@/app/api/client/_proxy";

/** 공유 링크용 결과 토큰 재발급 — BYOD 만. 참가자 자격(X-Participant-Token). 쿠키는 넘기지 않는다(ADR-0007). */
export const POST = proxyRoute(
  "POST",
  "/api/participant/compose-jobs/[jobId]/result-access",
  { eventCredential: "participant" },
);
