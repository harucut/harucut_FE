import { proxyRoute } from "@/app/api/client/_proxy";

/** 플랫폼 CMS — 공간 종류(업체/주최자) 설정. 업체 공간은 멤버가 사진을 받지 않는다. 사유는 감사 로그에 남는다. */
export const PATCH = proxyRoute("PATCH", "/api/admin/workspaces/[workspaceId]/kind");
