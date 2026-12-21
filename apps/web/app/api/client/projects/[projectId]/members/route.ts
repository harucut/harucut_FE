import { proxyRoute } from "@/app/api/client/_proxy";

/** 프로젝트 멤버 목록(OWNER·ADMIN) — 운영 권한·사진 권한(P3-2). */
export const GET = proxyRoute("GET", "/api/auth/projects/[projectId]/members");
