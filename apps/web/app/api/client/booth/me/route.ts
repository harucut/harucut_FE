import { proxyRoute } from "@/app/api/client/_proxy";

/** 부스 기기 상태 + 배정 행사 참가 정보. 부스 기기 자격(X-Booth-Token). 쿠키는 넘기지 않는다(ADR-0007). */
export const GET = proxyRoute("GET", "/api/booth/me", { eventCredential: "booth" });
