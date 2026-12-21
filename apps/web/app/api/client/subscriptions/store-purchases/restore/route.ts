import { proxyRoute } from "@/app/api/client/_proxy";

/** 앱 구독 복원(P4-B) — 이 기기 스토어 계정의 구매를 이 계정에 다시 잇는다. 다른 계정에 묶인 구매는 옮기지 않는다(SUBS-008). */
export const POST = proxyRoute(
  "POST",
  "/api/auth/subscriptions/store-purchases/restore",
);
