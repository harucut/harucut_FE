import { proxyRoute } from "@/app/api/client/_proxy";

/** 이메일 인증 코드 검증 프록시 */
export const POST = proxyRoute("POST", "/api/email-auth/verification", {
  stripAuthCookies: true,
});
