import { proxyRoute } from "@/app/api/client/_proxy";

/** 프로젝트 멤버 권한 `{ operations[], permissions[] }` 를 통째로(없으면 만든다, 둘 다 비면 뺀다). */
export const PUT = proxyRoute("PUT", "/api/auth/projects/[projectId]/members/[userId]");

/** 프로젝트 멤버 빼기. */
export const DELETE = proxyRoute(
  "DELETE",
  "/api/auth/projects/[projectId]/members/[userId]",
);
