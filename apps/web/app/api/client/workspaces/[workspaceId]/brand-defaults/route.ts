import { proxyRoute } from "@/app/api/client/_proxy";

/** 공간(기업) 브랜드 기본값 — 행사 설정의 상속 가능한 필드 중 정한 것만. */
export const GET = proxyRoute(
  "GET",
  "/api/auth/workspaces/[workspaceId]/brand-defaults",
);

/** 공간 브랜드 기본값 수정 — 본문이 곧 머지 패치(null 이면 그 키를 지운다). */
export const PATCH = proxyRoute(
  "PATCH",
  "/api/auth/workspaces/[workspaceId]/brand-defaults",
);
