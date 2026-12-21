import { proxyRoute } from "@/app/api/client/_proxy";

/** 내가 만든 최근 묶음(다른 사람의 것은 보이지 않는다). */
export const GET = proxyRoute("GET", "/api/auth/events/[eventId]/exports");

/** 묶음 만들기 — 202 로 바로 돌아오고 압축은 서버 작업이 맡는다. */
export const POST = proxyRoute("POST", "/api/auth/events/[eventId]/exports");
