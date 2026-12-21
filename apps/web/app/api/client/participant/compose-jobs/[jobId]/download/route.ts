import { proxyRoute } from "@/app/api/client/_proxy";

/** 본인 결과 다운로드 URL(5분) — BYOD 만. 참가자 자격(X-Participant-Token). 쿠키는 넘기지 않는다(ADR-0007). */
export const POST = proxyRoute(
  "POST",
  "/api/participant/compose-jobs/[jobId]/download",
  { eventCredential: "participant" },
);
