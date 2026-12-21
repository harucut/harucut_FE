import { proxyRoute } from "@/app/api/client/_proxy";

/** 유효 설정 미리보기 `{ settings, sources }` — 공간 ⊕ 프로젝트 ⊕ 행사, 경로마다 출처. 게시하면 이 값이 들어간다. */
export const GET = proxyRoute("GET", "/api/auth/events/[eventId]/effective-settings");
