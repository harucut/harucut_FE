import { proxyRoute } from "@/app/api/client/_proxy";

/** 내 약관 동의 상태 프록시 (활성 약관 전체 기준). */
export const GET = proxyRoute("GET", "/api/auth/terms/consents/me");
