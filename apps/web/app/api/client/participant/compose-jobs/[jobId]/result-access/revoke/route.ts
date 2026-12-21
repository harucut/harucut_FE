import { proxyRoute } from "@/app/api/client/_proxy";

/** 이 사진의 결과 링크를 전부 끊는다 — BYOD 원 참가자만. 결과 토큰으로는 할 수 없다(R5 208줄). */
export const POST = proxyRoute(
  "POST",
  "/api/participant/compose-jobs/[jobId]/result-access/revoke",
  { eventCredential: "participant" },
);
