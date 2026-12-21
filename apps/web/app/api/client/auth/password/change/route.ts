import { proxyRoute } from "@/app/api/client/_proxy";

/** 비밀번호 변경 프록시 */
export const PATCH = proxyRoute("PATCH", "/api/harucut/change/password");
