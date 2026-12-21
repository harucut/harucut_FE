import { proxyRoute } from "@/app/api/client/_proxy";

/**
 * 약관 동의·철회 프록시.
 *
 * 본문은 **최상위가 배열**이다(`[{code, agreed}, ...]`). 객체로 감싸면 GEN-006 이라
 * 여기서 형태를 바꾸지 않고 그대로 흘려보낸다 — 검증은 lib/termsApi.ts 가 한다.
 */
export const POST = proxyRoute("POST", "/api/auth/terms/consents");
