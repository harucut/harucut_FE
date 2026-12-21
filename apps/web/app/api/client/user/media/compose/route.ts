import { proxyRoute } from "@/app/api/client/_proxy";

/**
 * 네컷 서버 합성 접수.
 *
 * 백엔드는 202 로 받고 결과는 나중에 준다 — 응답의 jobId 로 폴링한다(같은 경로의 [jobId]).
 * 본문: { frameId, sourceKeys(4개), idempotencyKey, backgroundColor? }
 */
export const POST = proxyRoute("POST", "/api/auth/user/media/compose");
