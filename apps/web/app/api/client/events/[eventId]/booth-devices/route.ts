import { proxyRoute } from "@/app/api/client/_proxy";

export const GET = proxyRoute("GET", "/api/auth/events/[eventId]/booth-devices");

export const POST = proxyRoute("POST", "/api/auth/events/[eventId]/booth-devices");
