import { proxyRoute } from "@/app/api/client/_proxy";

/** 행사 배분량 바꾸기(ADMIN, P3-4). 늘리면 409 ENT-005, 사용·예약 아래로 줄이면 409 ENT-006. */
export const PATCH = proxyRoute("PATCH", "/api/admin/entitlements/[entitlementId]");
