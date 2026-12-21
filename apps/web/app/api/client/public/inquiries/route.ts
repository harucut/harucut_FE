import { proxyRoute } from "@/app/api/client/_proxy";

/** 행사·기업 도입 문의 접수(ADR-0008 §6-1). 로그인 없이 받는다 — 서버가 IP 로 빈도를 막는다(분당 5회). */
export const POST = proxyRoute("POST", "/api/public/inquiries", {
  eventCredential: "none",
});
