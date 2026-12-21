import { proxyRoute } from "@/app/api/client/_proxy";

/** 푸시 받을 기기 등록 — { token(Expo 푸시 토큰), platform }. 같은 토큰은 무시, 다른 계정이 쓰던 토큰은 이 계정으로 옮긴다. */
export const POST = proxyRoute("POST", "/api/auth/devices");
