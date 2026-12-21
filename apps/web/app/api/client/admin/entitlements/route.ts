import { proxyRoute } from "@/app/api/client/_proxy";

/** 이용권 목록(ADMIN). */
export const GET = proxyRoute("GET", "/api/admin/entitlements");

/** 수동 이용권 부여(ADMIN) — 사유 필수. */
export const POST = proxyRoute("POST", "/api/admin/entitlements");
