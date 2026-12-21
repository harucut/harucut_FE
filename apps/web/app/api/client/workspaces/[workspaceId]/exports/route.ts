import { proxyRoute } from "@/app/api/client/_proxy";

/** 이 공간에서 내가 만든 최근 여러 행사 묶음(P3-5). */
export const GET = proxyRoute("GET", "/api/auth/workspaces/[workspaceId]/exports");

/** 여러 행사 묶음 만들기 — 담을 행사를 eventIds 로 명시한다. */
export const POST = proxyRoute("POST", "/api/auth/workspaces/[workspaceId]/exports");
