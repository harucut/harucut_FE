import { proxyRoute } from "@/app/api/client/_proxy";

/** 문의 상태·담당 메모(ADMIN). */
export const PATCH = proxyRoute("PATCH", "/api/admin/inquiries/[inquiryId]");
