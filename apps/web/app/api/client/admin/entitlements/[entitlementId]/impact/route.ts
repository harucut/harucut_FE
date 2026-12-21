import { proxyRoute } from "@/app/api/client/_proxy";

/** 회수 영향 미리보기(ADMIN) — 운영 중 행사·열린 예약. */
export const GET = proxyRoute("GET", "/api/admin/entitlements/[entitlementId]/impact");
