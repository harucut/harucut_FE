/**
 * 앱 구독 구매·복원(P4-B, R5 12절). 개인 앱은 스토어 인앱 결제로 판다 — 웹 PG 로 우회하지 않는다.
 *
 * 흐름: 웹(가격표·마이페이지) → 브리지(`iap-*`) → 셸이 StoreKit·Play Billing 으로 구매 → 증빙(iOS JWS·Android
 * purchaseToken)을 웹이 서버에 제출(`POST /api/auth/subscriptions/store-purchases`) → 서버 검증 뒤 셸이 거래를 마친다
 * (`iap-finish`). 마치지 않은 거래는 스토어가 다시 보내고, 안드로이드는 3일 안에 확인하지 않으면 환불된다.
 *
 * 규칙은 여기 둔다 — 모바일에는 테스트 러너가 없어 웹 jest(apps/web/lib/storePurchase.test.ts)로 지킨다.
 */

import { BRIDGE_FEATURE_VERSION } from './native-bridge-protocol';

/**
 * 앱 결제를 화면에 여는가. **사업 결정이다**(웹 결제 PAYMENTS_ENABLED 와 별개). 2026-10-27 사용자 결정으로 열었다가
 * 2026-11-29 첫 출시를 요금제 없이 내기로 하며 닫았다(PRICING_VISIBLE). 스토어 상품은 심사에 올리지 않고 남겨 둔다.
 * 꺼져 있으면 구매·복원 버튼을 그리지 않는다. 구독 출처 안내는 이 값과 상관없이 보인다.
 * 실제 결제는 스토어 콘솔 상품(harucut.plus.monthly)·서버 검증기(real)·새 앱 빌드가 있어야 된다 — 없으면 「구매할 수 없는 상품」으로 끝난다.
 */
export const STORE_PURCHASES_ENABLED = false;

/**
 * 플랫폼별로 지금 팔아도 되는가. **Android 는 닫아 둔다** — 서버에 Google Play 구매 검증이 아직 없어
 * (백엔드 `UnavailablePlayStoreVerifier`: 전부 SUBS-007) Play 결제는 돈이 나가는데 권한을 줄 수 없다.
 * 검증기가 들어오면 여기서 연다. 닫힌 플랫폼은 브라우저처럼 「결제 준비 중」을 보여 주고 구매·복원 버튼을 그리지 않는다.
 */
export function storePurchasesOpenOn(platform: 'ios' | 'android'): boolean {
  return STORE_PURCHASES_ENABLED && platform === 'ios';
}

/** 구매·복원 메시지를 아는 셸의 브리지 판. 판의 표는 native-bridge-protocol.ts 한 벌이다. */
export const STORE_PURCHASE_SHELL_VERSION = BRIDGE_FEATURE_VERSION.storePurchase;

export type StorePlatform = 'APP_STORE' | 'PLAY_STORE';

/** GET /api/auth/subscriptions 의 source. BASIC 이면 키가 없다. */
export type SubscriptionSource = 'WEB' | 'APP_STORE' | 'PLAY_STORE';

/**
 * 스토어 상품 id ↔ 등급. 백엔드 설정(harucut.plus.monthly 등)과 스토어 콘솔 상품 id 가 같아야 한다 — **실연동 미확인**.
 * 가격표에 카드가 있는 유료 등급(플러스)만 판다.
 */
export const STORE_PRODUCT_IDS = { plus: 'harucut.plus.monthly' } as const;

export function storePlatformOf(platform: 'ios' | 'android'): StorePlatform {
  return platform === 'ios' ? 'APP_STORE' : 'PLAY_STORE';
}

/** 구독을 어디서 관리하는지. 해지·변경은 결제한 곳에서만 된다(서버도 다른 출처의 해지를 SUBS-009 로 막는다). */
export function subscriptionManageHint(source: SubscriptionSource | null | undefined): string | null {
  switch (source) {
    case 'APP_STORE':
      return 'App Store 에서 구독 중이에요. 해지·변경은 iPhone 설정 > Apple 계정 > 구독에서 해요.';
    case 'PLAY_STORE':
      return 'Google Play 에서 구독 중이에요. 해지·변경은 Play 스토어 > 결제 및 정기 결제에서 해요.';
    case 'WEB':
      return '하루컷 웹에서 결제한 구독이에요.';
    default:
      return null;
  }
}

/** 409 SUBS-009 의 data.source 로 「어디서 관리하나」를 붙인다. 모르는 값이면 null. */
export function storeConflictSource(error: unknown): SubscriptionSource | null {
  const source = (error as { data?: { data?: { source?: unknown } } })?.data?.data?.source;
  return source === 'WEB' || source === 'APP_STORE' || source === 'PLAY_STORE' ? source : null;
}
