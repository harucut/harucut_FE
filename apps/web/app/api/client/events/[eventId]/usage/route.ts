import { proxyRoute } from "@/app/api/client/_proxy";

/** 행사에 적용된 이용권과 합성 사용량(ADR-0008 §6-3). 운영자 또는 그 행사 사진 권한이 있는 행사 고객. */
export const GET = proxyRoute("GET", "/api/auth/events/[eventId]/usage");
