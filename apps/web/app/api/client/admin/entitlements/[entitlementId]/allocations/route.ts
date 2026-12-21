import { proxyRoute } from "@/app/api/client/_proxy";

/** 기업 총량에서 행사 하나에 배분(ADMIN, P3-4). 합이 총량을 넘으면 409 ENT-005. */
export const POST = proxyRoute(
  "POST",
  "/api/admin/entitlements/[entitlementId]/allocations",
);
