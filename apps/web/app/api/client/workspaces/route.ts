import { proxyRoute } from "@/app/api/client/_proxy";

export const GET = proxyRoute("GET", "/api/auth/workspaces");

export const POST = proxyRoute("POST", "/api/auth/workspaces");
