import { proxyRoute } from "@/app/api/client/_proxy";

/** 초대 토큰은 본문으로만 받는다 — 쿼리에 실으면 접근 로그에 남는다. */
export const POST = proxyRoute("POST", "/api/auth/invitations/preview");
