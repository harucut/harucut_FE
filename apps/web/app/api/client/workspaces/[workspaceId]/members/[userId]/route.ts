import { proxyRoute } from "@/app/api/client/_proxy";

/** userId 는 회원 public id 또는 `me`(본인 탈퇴). */
export const PATCH = proxyRoute(
  "PATCH",
  "/api/auth/workspaces/[workspaceId]/members/[userId]",
);

export const DELETE = proxyRoute(
  "DELETE",
  "/api/auth/workspaces/[workspaceId]/members/[userId]",
);
