import { proxyRoute } from "@/app/api/client/_proxy";

/** 플랫폼 CMS — 계정 정지 해제. 사유는 감사 로그에 남는다. */
export const POST = proxyRoute("POST", "/api/admin/users/[userId]/unblock");
