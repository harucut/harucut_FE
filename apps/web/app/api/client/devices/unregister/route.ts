import { proxyRoute } from "@/app/api/client/_proxy";

/** 푸시 받을 기기 해제 — { token }. 없는 토큰이어도 200. 토큰은 경로·쿼리에 싣지 않는다(로그에 남지 않게). */
export const POST = proxyRoute("POST", "/api/auth/devices/unregister");
