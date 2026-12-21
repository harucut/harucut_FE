import { proxyRoute } from "@/app/api/client/_proxy";

/** 회원 탈퇴 프록시 + 프론트 쿠키 만료 */
export const DELETE = proxyRoute("DELETE", "/api/harucut/exit");
