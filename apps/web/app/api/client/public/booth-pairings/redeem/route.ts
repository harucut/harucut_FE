import { proxyRoute } from "@/app/api/client/_proxy";

/** 부스 연결 코드 → 기기 토큰. 자격 없음. 쿠키는 넘기지 않는다(ADR-0007). */
export const POST = proxyRoute("POST", "/api/public/booth-pairings/redeem", {
  eventCredential: "none",
});
