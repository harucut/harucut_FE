import { proxyRoute } from "@/app/api/client/_proxy";

/** 회원가입 프록시 */
export const POST = proxyRoute("POST", "/api/harucut/register", {
  stripAuthCookies: true,
});
