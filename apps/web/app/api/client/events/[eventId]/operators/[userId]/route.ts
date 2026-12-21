import { proxyRoute } from "@/app/api/client/_proxy";

/** 행사 운영자 배정(OWNER·ADMIN) — `{ operations[] }` 를 통째로, 빈 목록이면 뺀다. 대상은 OPERATOR 멤버(P3-2). */
export const PUT = proxyRoute("PUT", "/api/auth/events/[eventId]/operators/[userId]");
