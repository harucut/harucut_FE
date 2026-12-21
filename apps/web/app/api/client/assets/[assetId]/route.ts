import { proxyRoute } from "@/app/api/client/_proxy";

/** 자산 상태와 짧은 조회 URL(VERIFIED 일 때). Studio 테마 편집이 이미 고른 로고·배경을 미리 보여 줄 때 쓴다. */
export const GET = proxyRoute("GET", "/api/auth/assets/[assetId]");
