import { proxyRoute } from "@/app/api/client/_proxy";

/** 여러 행사 묶음 받기(P3-5) — 받을 때 기한·담긴 사진·행사마다 권한을 다시 본다. */
export const POST = proxyRoute(
  "POST",
  "/api/auth/workspaces/[workspaceId]/exports/[exportId]/download",
);
