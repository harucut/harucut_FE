import { proxyRoute } from "@/app/api/client/_proxy";

/**
 * access/refreshToken이 있으면 백엔드 user info로 프록시
 */
export const GET = proxyRoute("GET", "/api/auth/user/info");
