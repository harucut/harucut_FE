import { proxyRoute } from "@/app/api/client/_proxy";

export const GET = proxyRoute("GET", "/api/auth/events/[eventId]");

export const PATCH = proxyRoute("PATCH", "/api/auth/events/[eventId]");
