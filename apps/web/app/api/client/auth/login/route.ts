import { proxyRoute } from "@/app/api/client/_proxy";

/** 로그인 프록시 */
export const POST = proxyRoute("POST", "/api/harucut/login", {
  stripAuthCookies: true,
});
