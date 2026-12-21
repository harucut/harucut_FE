import { proxyRoute } from "@/app/api/client/_proxy";

export const GET = proxyRoute("GET", "/api/auth/user/frame-drafts/[draftId]");

export const PUT = proxyRoute("PUT", "/api/auth/user/frame-drafts/[draftId]");

export const DELETE = proxyRoute("DELETE", "/api/auth/user/frame-drafts/[draftId]");
