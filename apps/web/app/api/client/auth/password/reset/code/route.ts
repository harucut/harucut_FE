import { proxyRoute } from "@/app/api/client/_proxy";

/** 비밀번호 재설정 전용 코드 발송 프록시 (회원가입용 /api/email-auth/code 와 구분) */
export const POST = proxyRoute("POST", "/api/harucut/reset/password/code", {
  stripAuthCookies: true,
});
