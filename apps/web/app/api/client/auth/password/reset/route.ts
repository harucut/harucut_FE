import { proxyRoute } from "@/app/api/client/_proxy";

/** 비밀번호 재설정 프록시 */
export const PATCH = proxyRoute("PATCH", "/api/harucut/reset/password", {
  stripAuthCookies: true,
});
