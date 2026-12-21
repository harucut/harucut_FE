import { proxyRoute } from "@/app/api/client/_proxy";

/** 결과 다운로드 URL(5분). 결과 토큰(Authorization Bearer). 쿠키는 넘기지 않는다(ADR-0007). */
export const POST = proxyRoute("POST", "/api/public/results/download", {
  eventCredential: "result",
});
