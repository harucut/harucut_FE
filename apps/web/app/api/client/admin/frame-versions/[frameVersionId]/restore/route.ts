import { proxyRoute } from "@/app/api/client/_proxy";

/** 시스템 프레임 발행본 회수 되돌리기. */
export const POST = proxyRoute(
  "POST",
  "/api/admin/frame-versions/[frameVersionId]/restore",
);
