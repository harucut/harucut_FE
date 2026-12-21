import { proxyRoute } from "@/app/api/client/_proxy";

/** 공간의 프로젝트 목록(최신순, 보관 포함). P3-1 — 조직 공간 OWNER·ADMIN. */
export const GET = proxyRoute("GET", "/api/auth/workspaces/[workspaceId]/projects");

/** 프로젝트 만들기 `{ name, brandDefaults? }`. */
export const POST = proxyRoute("POST", "/api/auth/workspaces/[workspaceId]/projects");
