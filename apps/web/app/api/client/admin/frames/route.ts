import { proxyRoute } from "@/app/api/client/_proxy";

/** 시스템 프레임 목록(ADMIN). */
export const GET = proxyRoute("GET", "/api/admin/frames");
