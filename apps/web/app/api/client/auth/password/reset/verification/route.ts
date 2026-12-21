import { proxyRoute } from "@/app/api/client/_proxy";

/** 비밀번호 재설정 코드 검증 프록시 */
export const POST = proxyRoute("POST", "/api/harucut/reset/password/verification", {
  stripAuthCookies: true,
});
