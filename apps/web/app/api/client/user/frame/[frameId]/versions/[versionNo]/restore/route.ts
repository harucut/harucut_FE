import { proxyRoute } from "@/app/api/client/_proxy";

/** 공간 프레임 발행본 회수 되돌리기. */
export const POST = proxyRoute(
  "POST",
  "/api/auth/user/frame/[frameId]/versions/[versionNo]/restore",
);
