/**
 * 네이티브 브리지 프로토콜 — 웹과 앱 셸이 **같이 가져다 쓰는 값**.
 *
 * 브리지는 한 쌍이다(apps/web/lib/nativeBridge.ts ↔ apps/mobile/lib/native-bridge.ts). 예전에는 메시지 모양·실패
 * 코드·조각 크기·판 수를 양쪽에 손으로 베껴 두고 주석으로만 서로를 가리켰다 — 한쪽만 고치면 갈라지고, 웹이 메시지
 * `type` 을 틀리게 적어도 컴파일러가 잡지 못했다. 여기 한 벌로 두면 한쪽만 고친 변경이 타입 오류로 드러난다.
 *
 * 타입과 상수뿐이다. 기기 기능은 셸에, 보낼지 말지의 판단은 웹에 그대로 있다.
 */

/**
 * 실패 사유 중 **사용자에게 그대로 보여도 되는** 것에만 붙는 표식.
 *
 * `reason` 에는 두 가지가 섞여 온다 — 네이티브가 한국어로 쓴 안내와, catch 로 주워 온 원문(영문·기기별 문구)이다.
 * 코드가 붙은 실패만 웹이 믿고 `reason` 을 그대로 띄운다. 코드가 없으면 화면별 폴백 문구다.
 *
 * 순서대로:
 *  - `photo-permission-blocked` — 설정에서 켜야 한다. 다시 물어도 대화상자가 뜨지 않으므로 재시도 안내는 거짓말이 된다.
 *  - `photo-permission-denied` — 이번에 거절했다. 다음에 다시 물을 수 있다.
 *  - `purchase-cancelled` — 사용자가 스토어 결제 창을 닫았다. 웹은 아무 안내도 띄우지 않는다.
 *  - `store-unavailable` — 스토어에 닿지 못했거나 결제가 끝나지 않았다(승인 대기 포함). reason 을 그대로 띄운다.
 */
export const BRIDGE_FAILURE_CODES = [
  'photo-permission-blocked',
  'photo-permission-denied',
  'purchase-cancelled',
  'store-unavailable',
] as const;

export type BridgeFailureCode = (typeof BRIDGE_FAILURE_CODES)[number];

/** 셸이 웹에 돌려주는 답. */
export type BridgeResult = {
  ok: boolean;
  reason?: string;
  code?: BridgeFailureCode;
  /** 값을 돌려주는 메시지(iap-*·push-token)만 싣는다. 웹은 모양을 믿지 않고 걸러 읽는다. */
  data?: unknown;
};

/** 웹이 셸에 보내는 메시지. `id` 가 있는 것은 답을 기다리는 메시지다. */
export type BridgeMessage =
  | { type: 'save-url'; id: string; url: string; filename: string }
  | { type: 'notify-permission'; id: string }
  | { type: 'camera-permission'; id: string }
  | { type: 'notify-local'; id: string; title: string; body?: string; secondsFromNow?: number }
  | { type: 'theme'; scheme: 'light' | 'dark' }
  | { type: 'save-begin'; id: string; filename: string; total: number }
  | { type: 'save-chunk'; id: string; index: number; data: string }
  | { type: 'save-end'; id: string }
  | { type: 'share'; id: string; title?: string; message?: string; url: string }
  | { type: 'share-image'; id: string; url: string; filename: string }
  | { type: 'share-instagram-story'; id: string; url: string; filename: string }
  | { type: 'haptic'; style?: 'light' | 'medium' | 'heavy' }
  | { type: 'orientation'; mode: 'free' | 'portrait' }
  | { type: 'iap-products'; id: string; productIds: string[] }
  | { type: 'iap-purchase'; id: string; productId: string; accountToken: string }
  | { type: 'iap-restore'; id: string; sync?: boolean }
  | { type: 'iap-finish'; id: string; proofs: string[] }
  | { type: 'push-token'; id: string };

/**
 * 웹이 blob 을 base64 로 쪼개 보낼 때의 조각 크기(바이트). 셸은 같은 값으로 받을 조각 수의 상한을 잡는다.
 *
 * **3의 배수여야 한다.** 웹은 조각마다 btoa 를 따로 걸기 때문에, 3으로 나누어떨어지지 않으면 마지막이 아닌 조각 끝에도
 * `=` 패딩이 붙는다. 셸은 조각을 그대로 이어 붙여 **하나의** base64 로 디코딩하므로 첫 패딩 뒤가 통째로 잘리거나
 * 디코딩이 실패한다 — PNG 손상 또는 저장 실패. 512KB(524288)는 3의 배수가 아니라 510KB 로 내린다 — 522240 = 3 × 174080.
 */
export const BRIDGE_CHUNK_BYTES = 510 * 1024;

/**
 * 웹이 조각을 다 보낸 뒤 저장 답을 기다리는 시간. 셸은 이보다 오래 남은 미완료 전송을 버린다 — 이어 붙여도 받을
 * 사람이 없다.
 */
export const BRIDGE_SAVE_REPLY_TIMEOUT_MS = 120_000;

/**
 * 기능마다 **그것이 들어 있다고 보장되는 첫 브리지 판**.
 *
 * **웹은 자기보다 오래된 앱 바이너리 위에서도 돈다** — 스토어 업데이트를 미룬 사용자는 옛 셸로 최신 웹을 연다. 그
 * 셸에는 새 메시지를 받을 분기가 없어 답이 영영 오지 않고, 답을 기다리는 웹은 타임아웃(60~120초)까지 버튼이 묶인다.
 * 그래서 웹은 답을 기다리는 메시지를 보내기 전에 이 표로 「이 셸이 그 메시지를 아는가」를 가르고, 모르면 보내지 않는다.
 *
 * 판의 이력:
 * - 1 — 저장·공유·햅틱·알림·테마
 * - 2 — `camera-permission` 추가
 * - 3 — 앱 구독 `iap-products`·`iap-purchase`·`iap-restore`·`iap-finish` 추가(P4-B, apps/mobile/lib/store-purchase.ts)
 * - 4 — 서버 푸시 `push-token` 추가(Expo 푸시 토큰, 알림 권한이 있을 때만). 구글 로그인을 시스템 브라우저로 가로채는
 *   셸(apps/mobile/lib/app-login.ts)이 들어 있다고 보장되는 첫 판이기도 하다 — 메시지가 아니라 셸의 탐색 가로채기라 판을
 *   따로 올리지 않았고, 판 3과 판 4 사이에 들어갔다. 웹은 이 판부터 구글 버튼을 보인다.
 * - (판 그대로) 화면 방향 `orientation` 추가(2026-11-15). 답을 기다리지 않는 메시지라 판을 올리지 않는다 —
 *   모르는 옛 셸은 그냥 지나가고 세로 고정 그대로다.
 * - 5 — 사진 파일 공유 `share-image` 추가(2026-11-15, expo-sharing). 옛 셸에서 웹은 예전처럼 링크를 공유한다.
 * - 6 — 인스타그램 스토리 바로 보내기 `share-instagram-story` 추가(2026-12-01, apps/mobile/modules/instagram-stories).
 *   옛 셸에서 웹은 `share-image` 로 공유 창을 띄운다.
 * - 7 — Apple 로그인도 시스템 브라우저로 가로챈다(2026-12-02, app-login.ts 의 APP_LOGIN_PROVIDERS). 메시지는 그대로지만
 *   웹은 이 판부터 Apple 버튼을 보인다 — 옛 셸은 appleid.apple.com 을 Safari 로 내보내 로그인이 끊긴다.
 */
export const BRIDGE_FEATURE_VERSION = {
  cameraPermission: 2,
  storePurchase: 3,
  pushToken: 4,
  googleLogin: 4,
  shareImage: 5,
  instagramStory: 6,
  appleLogin: 7,
} as const;

/**
 * 지금 소스로 빌드한 셸이 아는 브리지 판. 셸이 콘텐츠 로드 전에 `__HARUCUT_NATIVE__.version` 으로 심는다
 * (apps/mobile/components/harucut-web-shell.tsx).
 *
 * **웹이 답을 기다리는 메시지를 새로 넣을 때 이 값을 올리고**, 위 표에 그 기능의 첫 판을 적는다.
 *
 * **이 값은 앱을 빌드할 때 바이너리에 박힌다.** 여기를 고치고 웹만 배포해도 이미 깔린 앱이 심는 값은 달라지지 않는다 —
 * 웹은 이 상수가 아니라 셸이 심어 준 값(`window.__HARUCUT_NATIVE__.version`)을 위 표와 견준다.
 */
export const BRIDGE_VERSION = 7;

/** 스토어에 닿지 못했을 때의 안내. 셸이 `store-unavailable` 과 함께 싣고, 웹도 믿을 수 없는 실패의 폴백으로 쓴다. */
export const STORE_UNAVAILABLE_MESSAGE = '스토어에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.';
