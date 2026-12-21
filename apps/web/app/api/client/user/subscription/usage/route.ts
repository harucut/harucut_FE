import { proxyRoute } from "@/app/api/client/_proxy";

/** 구독 사용량 조회 프록시 (프레임 보관 한도·사용량) */
export const GET = proxyRoute("GET", "/api/auth/user/subscription/usage");
