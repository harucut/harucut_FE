import { proxyRoute } from "@/app/api/client/_proxy";

/** 회차 종료 + 그 참가자 세션 회수. 부스 기기 자격(X-Booth-Token). 쿠키는 넘기지 않는다(ADR-0007). */
export const POST = proxyRoute("POST", "/api/booth/capture-runs/[captureRunId]/close", {
  eventCredential: "booth",
});
