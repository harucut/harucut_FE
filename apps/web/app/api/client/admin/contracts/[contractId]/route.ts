import { proxyRoute } from "@/app/api/client/_proxy";

/** 계약 상태 전이(ADMIN). ACTIVE 로 바꾸면 이용권이 생긴다. */
export const PATCH = proxyRoute("PATCH", "/api/admin/contracts/[contractId]");
