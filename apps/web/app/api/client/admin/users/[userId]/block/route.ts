import { proxyRoute } from "@/app/api/client/_proxy";

/** 플랫폼 CMS — 계정 정지. 모든 세션이 끊긴다. 사유는 감사 로그에 남는다. */
export const POST = proxyRoute("POST", "/api/admin/users/[userId]/block");
