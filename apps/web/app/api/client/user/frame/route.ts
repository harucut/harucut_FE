import { proxyRoute } from "@/app/api/client/_proxy";

export const GET = proxyRoute("GET", "/api/auth/user/frame");

export const POST = proxyRoute("POST", "/api/auth/user/frame");
