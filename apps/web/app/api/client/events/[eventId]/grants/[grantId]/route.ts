import { proxyRoute } from "@/app/api/client/_proxy";

export const PATCH = proxyRoute("PATCH", "/api/auth/events/[eventId]/grants/[grantId]");

export const DELETE = proxyRoute(
  "DELETE",
  "/api/auth/events/[eventId]/grants/[grantId]",
);
