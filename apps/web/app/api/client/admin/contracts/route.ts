import { proxyRoute } from "@/app/api/client/_proxy";

/** 계약 목록(ADMIN). */
export const GET = proxyRoute("GET", "/api/admin/contracts");

/** 계약 만들기(ADMIN) — DRAFT 로 만든다. */
export const POST = proxyRoute("POST", "/api/admin/contracts");
