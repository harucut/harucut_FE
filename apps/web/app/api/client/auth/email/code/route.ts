import { proxyRoute } from "@/app/api/client/_proxy";

/** 이메일 인증 코드 전송 프록시 */
export const POST = proxyRoute("POST", "/api/email-auth/code", {
  stripAuthCookies: true,
});
