import { proxyRoute } from "@/app/api/client/_proxy";

/** 플랫폼 CMS — 문의 목록(ADMIN). 권한은 백엔드가 /api/admin/** 전체에서 본다. */
export const GET = proxyRoute("GET", "/api/admin/inquiries");
