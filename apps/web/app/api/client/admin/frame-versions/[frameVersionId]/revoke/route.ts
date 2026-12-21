import { proxyRoute } from "@/app/api/client/_proxy";

/** 시스템 프레임 발행본 긴급 회수. 새 게시·접수에서 막힌다. 이미 만든 사진은 그대로다. */
export const POST = proxyRoute(
  "POST",
  "/api/admin/frame-versions/[frameVersionId]/revoke",
);
