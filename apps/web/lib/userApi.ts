"use client";

import { DEFAULT_REQUEST_DEADLINE_MS, withRequestDeadline } from "@/lib/requestDeadline";
import { clientApi } from "@/lib/clientApi";
import type {
  ApiEnvelope,
  Subscription,
  SubscriptionUsage,
  UserInfo,
} from "@/lib/api-types";
import { apiData } from "@/lib/apiEnvelope";

export type { UserInfo } from "@/lib/api-types";

export async function getMyUserInfo() {
  return apiData<UserInfo>("내 정보", clientApi.get("/api/client/user-info", {
    cache: "no-store",
  }));
}

/** 구독 사용량(프레임 보관 한도·사용량) 조회 */
export async function getSubscriptionUsage({ skipTermsGate = false }: { skipTermsGate?: boolean } = {}) {
  return apiData<SubscriptionUsage>("구독 사용량", withRequestDeadline(DEFAULT_REQUEST_DEADLINE_MS, (signal) => clientApi.get(
    "/api/client/user/subscription/usage",
    { cache: "no-store", signal, skipTermsGate },
  )));
}

/**
 * 내 구독(결제 주기·자동갱신).
 *
 * 사용량 조회(`getSubscriptionUsage`)와 다른 것을 준다 — 저쪽은 프레임 보관 한도고
 * 이쪽은 언제까지 유료인지다. 응답에 data 가 없으면 null 이다.
 * 구독 행이 없으면 서버가 404(SUBS-004)를 내는데(정상 가입 흐름에서는 생기지 않는다), 여기서는 잡지 않고 던진다 —
 * 화면이 안 죽게 눕히는 것은 부르는 쪽이다(app/mypage/page.tsx 의 `.catch(() => null)`, lib/storePurchase.ts 의 try).
 */
export async function getMySubscription(): Promise<Subscription | null> {
  const res = await clientApi.get<ApiEnvelope<Subscription>>(
    "/api/client/subscriptions",
    { cache: "no-store" },
  );
  return res.data.data ?? null;
}
