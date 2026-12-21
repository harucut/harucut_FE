import { proxyRoute } from "@/app/api/client/_proxy";

export const GET = proxyRoute("GET", "/api/auth/user/frame/[frameId]");

export const PUT = proxyRoute("PUT", "/api/auth/user/frame/[frameId]");

export const DELETE = proxyRoute("DELETE", "/api/auth/user/frame/[frameId]");
