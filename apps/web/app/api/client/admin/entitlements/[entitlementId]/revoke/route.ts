import { proxyRoute } from "@/app/api/client/_proxy";

/** 이용권 회수(ADMIN) — 사유 필수. */
export const POST = proxyRoute(
  "POST",
  "/api/admin/entitlements/[entitlementId]/revoke",
);
