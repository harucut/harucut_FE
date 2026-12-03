"use client";

import { STORE_PURCHASE_SHELL_VERSION } from "@harucut/shared";

/**
 * 네이티브 셸(앱) 안에서 돌 때만 켜지는 다리.
 *
 * 앱은 이제 자기 화면을 그리지 않고 이 웹을 그대로 띄운다(apps/mobile). 대신 웹이 못 하는 일
 * 몇 가지만 네이티브에 넘긴다 — 사진첩 저장, 공유 시트, 햅틱. 브라우저에서 열렸을 때는
 * 이 모듈의 모든 함수가 "네이티브 없음"을 돌려주므로 호출부는 분기 하나만 두면 된다.
 *
 * ## 왜 저장을 네이티브가 하나
 *
 * 웹의 저장은 전부 `blob:` URL + `<a download>` 클릭이다. 그런데 안드로이드 WebView 는
 * download 속성을 무시하고 blob 은 DownloadListener 로도 못 받는다. iOS WKWebView 에는
 * 저장 UI 자체가 없다. 즉 셸 안에서는 링크 클릭 방식이 **아무 일도 일어나지 않고 조용히 실패**한다.
 * 그래서 결과물을 네이티브로 넘겨 MediaLibrary 로 저장한다.
 *
 * ## 큰 이미지를 어떻게 넘기나
 *
 * 서버 합성이 붙으면 결과물이 https URL 이라 주소만 넘기면 된다(네이티브가 내려받는다).
 * 하지만 비회원 흐름은 브라우저에서 만든 blob 이라 주소가 없다. 그래서 base64 로 쪼개 보낸다 —
 * postMessage 한 번에 수 MB 짜리 문자열을 실으면 WebView 가 버벅이거나 잘린다.
 */

/**
 * 조각 크기는 **3의 배수**여야 한다.
 *
 * 조각마다 btoa 를 따로 걸기 때문에, 3으로 나누어떨어지지 않으면 마지막이 아닌 조각 끝에도
 * `=` 패딩이 붙는다. 네이티브는 조각을 그대로 이어 붙여 **하나의** base64 로 디코딩하므로
 * (apps/mobile/lib/native-bridge.ts 의 saveBase64Chunks) 첫 패딩 뒤가 통째로 잘리거나
 * 디코딩이 실패한다 — PNG 손상 또는 저장 실패.
 * 512KB(524288)는 3의 배수가 아니라 510KB 로 내린다 — 522240 = 3 × 174080.
 */
const CHUNK_SIZE = 510 * 1024;

type NativeShellInfo = {
  /**
   * 이 셸이 아는 브리지 판 수.
   *
   * **웹은 자기보다 오래된 앱 바이너리 위에서도 돈다** — 업데이트를 미룬 사용자는 옛 셸로
   * 최신 웹을 연다. 그 셸에는 새 메시지를 받을 분기가 없어 답이 오지 않고, 답을 기다리는
   * 쪽은 타임아웃까지 묶인다. 그래서 답을 기다리는 새 메시지는 **보내기 전에 이 값을 본다.**
   *
   * 값의 소유자는 `apps/mobile/lib/native-bridge.ts` 의 `BRIDGE_VERSION` 이다.
   */
  version: number;
  platform: "android" | "ios";
};

/**
 * 실패 사유 중 **사용자에게 그대로 보여도 되는** 것에만 붙는 표식.
 *
 * `reason` 에는 두 가지가 섞여 온다 — 네이티브가 한국어로 쓴 안내와, catch 로 주워 온
 * 원문(영문·기기별 문구)이다. 코드가 붙은 실패만 웹이 믿고 `reason` 을 그대로 띄운다.
 *
 * **값의 소유자는 `apps/mobile/lib/native-bridge.ts` 의 `BridgeFailureCode` 다.** 여기는
 * 그것을 비추기만 한다 — 새 값을 여기서 만들지 않는다(프로토콜은 한 쌍이다).
 */
export type BridgeFailureCode =
  /** 설정에서 켜야 한다. 다시 물어도 대화상자가 뜨지 않으므로 재시도 안내는 거짓말이 된다. */
  | "photo-permission-blocked"
  /** 이번에 거절했다. 다음에 다시 물을 수 있다. */
  | "photo-permission-denied"
  /** 사용자가 스토어 결제 창을 닫았다. 아무 안내도 띄우지 않는다. */
  | "purchase-cancelled"
  /** 스토어에 닿지 못했거나 결제가 끝나지 않았다(승인 대기 포함). */
  | "store-unavailable";

const BRIDGE_FAILURE_CODES: readonly string[] = [
  "photo-permission-blocked",
  "photo-permission-denied",
  "purchase-cancelled",
  "store-unavailable",
];

/**
 * 셸이 보낸 값을 그대로 믿지 않는다.
 *
 * 이 코드는 "reason 을 화면에 그대로 띄워도 된다"는 허가증이라, 모르는 값이 허가증 노릇을
 * 하면 네이티브 영문 원문이 한국어 화면으로 샌다. 아는 값만 통과시킨다.
 */
function isBridgeFailureCode(value: unknown): value is BridgeFailureCode {
  return typeof value === "string" && BRIDGE_FAILURE_CODES.includes(value);
}

type NativeResult = {
  ok: boolean;
  reason?: string;
  code?: BridgeFailureCode;
  /** 값을 돌려주는 메시지(iap-*)만 싣는다. 모양을 믿지 않고 아래 함수들이 걸러 읽는다. */
  data?: unknown;
};

/**
 * 네이티브 저장 실패를 화면까지 실어 나르는 오류.
 *
 * 왜 일반 `Error` 로는 안 되나 — `getUserFacingApiErrorMessage()` 는 일반 Error 의 message 를
 * **일부러** 버린다(`apps/web/lib/apiError.ts` 의 `getServerMessage`). 서버 영문 원문이 화면에
 * 새는 것을 막는 장치인데, 저장 실패를 `new Error(reason)` 으로 바꾸면 여기에 같이 걸려
 * "설정에서 사진 접근을 허용해 주세요." 까지 버려진다. 재시도로는 **절대** 풀리지 않는
 * 권한 거절에 `잠시 후 다시 시도해 주세요.` 만 뜨고, 사용자는 무엇을 해야 하는지 모른다.
 *
 * 그래서 코드가 붙은 실패만 `userMessage` 를 갖는다. 호출부는 이 값이 있으면 그것을 띄우고,
 * 없으면 지금까지처럼 화면별 폴백으로 간다(`getNativeSaveErrorMessage`).
 *
 * 문구 자체는 여기서 만들지 않는다 — 소유자는 네이티브다. 웹은 믿을지 말지만 정한다.
 */
export class NativeSaveError extends Error {
  readonly code?: BridgeFailureCode;
  /** 화면에 그대로 띄워도 되는 문구. 믿을 수 없는 실패면 undefined. */
  readonly userMessage?: string;

  constructor(result: { reason?: string; code?: unknown }) {
    super(result.reason ?? "사진첩에 저장하지 못했어요.");
    this.name = "NativeSaveError";

    if (!isBridgeFailureCode(result.code)) return;
    this.code = result.code;
    this.userMessage = result.reason?.trim() || undefined;
  }
}

/**
 * 저장 실패가 **화면에 그대로 띄워도 되는** 문구를 갖고 있으면 그것을, 아니면 null.
 *
 * 호출부는 `getNativeSaveErrorMessage(error) ?? getUserFacingApiErrorMessage(error, 폴백)` 로
 * 쓴다. null 이면 지금까지의 동작과 완전히 같다.
 */
export function getNativeSaveErrorMessage(error: unknown): string | null {
  return error instanceof NativeSaveError ? error.userMessage ?? null : null;
}

declare global {
  interface Window {
    /** 셸이 콘텐츠 로드 전에 심는다. 이 값이 있으면 앱 안이다. */
    __HARUCUT_NATIVE__?: NativeShellInfo;
    /** 셸이 결과를 돌려줄 때 부른다. */
    __harucutNativeResolve__?: (id: string, result: NativeResult) => void;
    ReactNativeWebView?: { postMessage: (message: string) => void };
  }
}

export function getNativeShell(): NativeShellInfo | null {
  if (typeof window === "undefined") return null;
  const info = window.__HARUCUT_NATIVE__;
  if (!info || typeof window.ReactNativeWebView?.postMessage !== "function") {
    return null;
  }
  return info;
}

/** 앱 셸 안인가. 서버 렌더에서는 항상 false 라 하이드레이션이 어긋나지 않는다. */
export function isNativeShell() {
  return getNativeShell() !== null;
}

/**
 * 구글 로그인 시작을 시스템 브라우저로 가로채는 셸의 최소 판 수. 메시지가 아니라 셸의 탐색 가로채기라 판 수를 따로 올리지
 * 않았다 — 이 기능은 판 3과 판 4 사이에 들어갔으므로, 들어 있다고 보장되는 첫 판이 4 다. 옛 셸에서 버튼을 누르면 WebView
 * 안에서 구글로 넘어가 `disallowed_useragent` 로 막힌다.
 */
const APP_LOGIN_SHELL_VERSION = 4;

/**
 * Apple 로그인을 시스템 브라우저로 가로채는 셸의 최소 판 수. 옛 셸에서 누르면 WebView 가 appleid.apple.com 을
 * 허용 도메인 밖으로 보고 Safari 로 내보내 로그인이 앱으로 돌아오지 않는다.
 */
const APPLE_LOGIN_SHELL_VERSION = 7;

function shellVersion(shell: NativeShellInfo) {
  return typeof shell.version === "number" ? shell.version : 0;
}

/**
 * 앱 안에서 구글 로그인을 보일까. 셸 밖(일반 웹·폰 브라우저)이면 늘 보인다.
 * iPhone 앱에서는 보이지 않는다 — 앱에서는 플랫폼마다 그 회사 로그인 하나만 둔다(iPhone 은 Apple, 안드로이드는 구글).
 */
export function supportsGoogleLogin() {
  const shell = getNativeShell();
  if (!shell) return true;
  return shell.platform !== "ios" && shellVersion(shell) >= APP_LOGIN_SHELL_VERSION;
}

/** 앱 안에서 Apple 로그인을 보일까. 셸 밖이면 늘 보이고, 안드로이드 앱에서는 보이지 않는다. */
export function supportsAppleLogin() {
  const shell = getNativeShell();
  if (!shell) return true;
  return shell.platform !== "android" && shellVersion(shell) >= APPLE_LOGIN_SHELL_VERSION;
}

/**
 * 이 앱에서 보여야 할 소셜 로그인이 셸이 오래돼 빠졌다면 그 제공자. 화면은 「앱을 업데이트하면 쓸 수 있어요」를 띄운다.
 * iPhone 앱은 Apple(판 7부터), 안드로이드 앱은 구글(판 4부터). 셸 밖이면 null.
 */
export function socialLoginNeedingAppUpdate(): "google" | "apple" | null {
  const shell = getNativeShell();
  if (!shell) return null;
  if (shell.platform === "ios") return shellVersion(shell) >= APPLE_LOGIN_SHELL_VERSION ? null : "apple";
  return shellVersion(shell) >= APP_LOGIN_SHELL_VERSION ? null : "google";
}

const pending = new Map<string, (result: NativeResult) => void>();

function ensureResolver() {
  if (typeof window === "undefined") return;
  if (window.__harucutNativeResolve__) return;
  window.__harucutNativeResolve__ = (id, result) => {
    const resolve = pending.get(id);
    if (!resolve) return;
    pending.delete(id);
    resolve(result);
  };
}

function newId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function post(message: Record<string, unknown>) {
  window.ReactNativeWebView?.postMessage(JSON.stringify(message));
}

/** 답을 기다리는 요청. 셸이 죽어 아무 답이 없을 때를 대비해 상한을 둔다. */
function request(
  message: Record<string, unknown>,
  { timeoutMs = 60_000 }: { timeoutMs?: number } = {},
): Promise<NativeResult> {
  ensureResolver();
  const id = newId();

  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      resolve({ ok: false, reason: "네이티브 응답이 없어요." });
    }, timeoutMs);

    pending.set(id, (result) => {
      clearTimeout(timer);
      resolve(result);
    });

    post({ ...message, id });
  });
}

/**
 * Blob 을 바이트로 읽는다.
 *
 * `Blob.arrayBuffer()` 는 iOS 14 미만 WebView 에 없다. 없을 때 그냥 던지면 저장이 조용히
 * 실패하므로 FileReader 로 되돌아간다 — 둘 다 없는 환경은 우리 지원 범위 밖이다.
 */
async function readBlobBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === "function") {
    return new Uint8Array(await blob.arrayBuffer());
  }

  const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error("blob 을 읽지 못했어요."));
    reader.readAsArrayBuffer(blob);
  });

  return new Uint8Array(buffer);
}

async function blobToBase64Chunks(blob: Blob) {
  const buffer = await readBlobBytes(blob);
  const chunks: string[] = [];

  for (let offset = 0; offset < buffer.length; offset += CHUNK_SIZE) {
    const slice = buffer.subarray(offset, offset + CHUNK_SIZE);
    // 큰 배열을 String.fromCharCode(...slice) 로 한 번에 펼치면 스택이 넘친다.
    let binary = "";
    for (let i = 0; i < slice.length; i += 1) binary += String.fromCharCode(slice[i]);
    chunks.push(btoa(binary));
  }

  return chunks;
}

/**
 * 원격 이미지를 사진첩에 저장한다. 네이티브가 직접 내려받으므로 웹은 주소만 넘긴다.
 * 셸 밖이면 `null` — 호출부가 기존 브라우저 다운로드로 진행하면 된다.
 */
export async function nativeSaveImageUrl(url: string, filename: string) {
  if (!isNativeShell()) return null;
  return request({ type: "save-url", url, filename });
}

/** 브라우저가 만든 결과물(blob)을 사진첩에 저장한다. base64 로 쪼개 넘긴다. */
export async function nativeSaveImageBlob(blob: Blob, filename: string) {
  if (!isNativeShell()) return null;

  ensureResolver();
  const id = newId();
  const chunks = await blobToBase64Chunks(blob);

  const done = new Promise<NativeResult>((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      resolve({ ok: false, reason: "네이티브 응답이 없어요." });
    }, 120_000);
    pending.set(id, (result) => {
      clearTimeout(timer);
      resolve(result);
    });
  });

  post({ type: "save-begin", id, filename, total: chunks.length });
  chunks.forEach((data, index) => post({ type: "save-chunk", id, index, data }));
  post({ type: "save-end", id });

  return done;
}

/** 네이티브 공유 시트. WebView 에는 navigator.share 가 없어서 이쪽으로 보낸다. */
export async function nativeShare(args: { title?: string; message?: string; url: string }) {
  if (!isNativeShell()) return null;
  return request({ type: "share", ...args }, { timeoutMs: 120_000 });
}

/** `share-image` 를 처리하는 셸의 최소 판 수(native-bridge.ts 의 BRIDGE_VERSION). */
const SHARE_IMAGE_SHELL_VERSION = 5;

/**
 * 사진 **파일**을 앱 공유 창에 넘긴다. 네이티브가 이 주소에서 내려받아 넘긴다(apps/mobile/lib/native-bridge.ts 의
 * shareRemoteImage). 셸 밖이거나 이 메시지를 모르는 옛 셸이면 null — 호출부는 링크 공유로 간다(lib/share.ts 의 sharePhoto).
 *
 * 답은 공유 창이 닫혀야 온다. 받는 앱에서 글을 쓰거나 스토리를 꾸미는 동안 열려 있을 수 있어 넉넉히 기다린다.
 */
export async function nativeShareImage(url: string, filename: string) {
  const shell = getNativeShell();
  // 판 수를 안 실은 셸도 이 메시지를 모르는 셸이다(`undefined < 5` 는 false 라 그냥 비교하면 통과한다).
  if (!shell || typeof shell.version !== "number" || shell.version < SHARE_IMAGE_SHELL_VERSION) return null;
  return request({ type: "share-image", url, filename }, { timeoutMs: 10 * 60_000 });
}

/** `share-instagram-story` 를 처리하는 셸의 최소 판 수(native-bridge.ts 의 BRIDGE_VERSION). */
const INSTAGRAM_STORY_SHELL_VERSION = 6;

/**
 * 사진을 인스타그램 **스토리 편집 화면**으로 바로 넘긴다 — 공유 창을 거치지 않는다(2026-12-01 「앱에서는 바로 가능하면
 * meta그거 해도 되니깐」). 메타 공식 방식이라 앱만 된다(iOS 대지·안드로이드 인텐트, apps/mobile/modules/instagram-stories).
 * 인스타그램이 없거나 메타 앱 ID 가 비어 있으면 셸이 기기 공유 창으로 넘긴다. 이 메시지를 모르는 옛 셸이면 null —
 * 호출부는 `share-image` 로 간다(lib/share.ts 의 sharePhoto).
 */
export async function nativeShareInstagramStory(url: string, filename: string) {
  const shell = getNativeShell();
  if (!shell || typeof shell.version !== "number" || shell.version < INSTAGRAM_STORY_SHELL_VERSION) return null;
  return request({ type: "share-instagram-story", url, filename }, { timeoutMs: 10 * 60_000 });
}

/** 셔터 같은 순간의 진동. 답을 기다리지 않는다 — 늦게 오면 촬영보다 뒤에 울린다. */
export function nativeHaptic(style: "light" | "medium" | "heavy" = "medium") {
  if (!isNativeShell()) return;
  post({ type: "haptic", style });
}

/* ──────────────────────────────────────────────────────────────────────────
   알림

   WebView 안에는 웹 Notification API 가 없다 — iOS WKWebView 는 지원하지 않고,
   안드로이드 WebView 도 권한 UI 가 없어 조용히 거절된다. 그래서 셸에 넘긴다.
   브라우저에서 열렸을 때는 전부 null 이라 호출부가 분기 하나만 두면 된다.
   ────────────────────────────────────────────────────────────────────────── */

/**
 * 알림 권한을 묻는다.
 *
 * **알림을 띄우려는 순간에 부르지 말 것.** 무엇에 동의하는지 모르는 채로는 대개 거절하고,
 * 한 번 거절하면 시스템이 두 번째부터 대화상자를 띄우지 않는다. 사용자가 이유를 아는
 * 자리에서(예: "다 되면 알려드릴까요?") 부른다.
 */
export async function nativeRequestNotificationPermission() {
  if (!isNativeShell()) return null;
  return request({ type: "notify-permission" }, { timeoutMs: 120_000 });
}

/** `camera-permission` 을 처리하는 셸의 최소 판 수(native-bridge.ts 의 BRIDGE_VERSION). */
const CAMERA_PERMISSION_SHELL_VERSION = 2;

/**
 * 파일 선택기를 열기 **전에** 카메라 권한을 받아 둔다.
 *
 * 왜 필요한가: 안드로이드 셸은 `android.permission.CAMERA` 를 선언해 두었다(촬영 화면의
 * `getUserMedia` 가 요구한다). react-native-webview 는 「선언돼 있는데 아직 안 받았다」이면
 * 파일 선택기에서 **「사진 찍기」 항목을 통째로 뺀다.** 그래서 촬영 화면을 한 번도 안 쓴
 * 사용자는 갤러리만 보게 된다.
 *
 * **답을 기다리되 실패해도 그냥 진행한다.** 거절해도 갤러리는 그대로 열리므로, 여기서
 * 막으면 사용자가 하려던 일까지 못 하게 된다. 앱이 아니거나 iOS 면 아무 일도 안 한다.
 *
 * 판 수를 먼저 본다. 이 메시지를 모르는 옛 셸은 `camera-permission` 을 받고도 **아무 답도
 * 하지 않아**(switch 에 분기가 없다) 아래 약속이 120초 타임아웃까지 안 끝난다 — 업데이트를
 * 미룬 사용자는 「사진 고르기」가 2분간 멈추고, 선택기는 사용자 제스처가 끝난 뒤에 열린다.
 * 그 셸에서는 보내지 않는다. 「사진 찍기」 항목은 예전처럼 빠지지만 사진은 그대로 고른다.
 */
export async function nativeEnsureCameraPermission() {
  const shell = getNativeShell();
  // 판 수를 안 실은 셸도 이 메시지를 모르는 셸이다. `undefined < 2` 는 false 라
  // 그냥 비교하면 게이트가 열린 채로 통과한다 — 형을 먼저 본다.
  if (
    !shell ||
    typeof shell.version !== "number" ||
    shell.version < CAMERA_PERMISSION_SHELL_VERSION
  )
    return null;
  return request({ type: "camera-permission" }, { timeoutMs: 120_000 });
}

/**
 * 로컬 알림. 권한이 없으면 묻지 않고 실패를 돌려준다.
 *
 * 쓰임새는 "기다려야 끝나는 일"이다 — 서버 합성이 최대 90초까지 걸리는데(lib/composeApi.ts),
 * 그 사이 사용자가 앱을 벗어나면 끝난 걸 알 방법이 없다.
 */
export async function nativeNotify(args: {
  title: string;
  body?: string;
  secondsFromNow?: number;
}) {
  if (!isNativeShell()) return null;
  return request({ type: "notify-local", ...args });
}

/**
 * 지금 화면이 밝은지 어두운지 셸에 알린다. 상태바 글자색이 이 값을 따라간다.
 *
 * 답을 기다리지 않는다 — 못 맞춰도 화면은 그대로 보인다.
 */
export function nativeSetColorScheme(scheme: "light" | "dark") {
  if (!isNativeShell()) return;
  post({ type: "theme", scheme });
}

/**
 * 앱 창을 돌려도 되는가. 앱은 세로 고정이고 촬영 화면만 기기를 돌리는 대로 따라간다(2026-11-15 「앱 회전 촬영 때만
 * 해주는 건? 가로로 찍는 사람도 많으니깐」) — 호출부는 hooks/useRotatableScreen.ts 하나다.
 *
 * 답을 기다리지 않는다. 이 메시지를 모르는 옛 셸은 그냥 지나가고 세로 고정 그대로라, 판 수로 거르지 않는다
 * (apps/mobile/lib/native-bridge.ts 의 BRIDGE_VERSION 주석). 브라우저에서는 아무 일도 안 한다 — 폰 브라우저는 원래 돈다.
 */
export function nativeSetOrientation(mode: "free" | "portrait") {
  if (!isNativeShell()) return;
  post({ type: "orientation", mode });
}

// ── 앱 구독 구매·복원(P4-B, R5 12절) ──

/**
 * 스토어 결과. 실패면 `message` 가 화면에 띄울 문구다(사용자가 닫았으면 null — 아무것도 띄우지 않는다).
 * 셸 밖이거나 구버전 셸이면 이 함수들은 null 을 돌려준다 — 호출부가 업데이트 안내를 맡는다(웹 PG 로 우회하지 않는다).
 */
export type StoreResult<T> = { ok: true; value: T } | { ok: false; message: string | null };

export type StoreProduct = { productId: string; displayPrice: string; title: string };
export type StoreProof = { productId: string; proof: string };

/** 구매·복원 메시지를 아는 셸인가. 셸 밖이면 false. */
export function supportsStorePurchase() {
  const shell = getNativeShell();
  return Boolean(shell && shell.version >= STORE_PURCHASE_SHELL_VERSION);
}

const STORE_FALLBACK = "스토어에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.";

function storeFailure(result: NativeResult): { ok: false; message: string | null } {
  if (result.code === "purchase-cancelled") return { ok: false, message: null };
  // 코드가 붙은 실패만 reason 을 믿는다(NativeSaveError 와 같은 규칙).
  return { ok: false, message: isBridgeFailureCode(result.code) ? result.reason?.trim() || STORE_FALLBACK : STORE_FALLBACK };
}

function isProof(value: unknown): value is StoreProof {
  const v = value as StoreProof | null;
  return v !== null && typeof v === "object" && typeof v.productId === "string" && typeof v.proof === "string" && v.proof.length > 0;
}

export async function nativeStoreProducts(productIds: string[]): Promise<StoreResult<StoreProduct[]> | null> {
  if (!supportsStorePurchase()) return null;
  const result = await request({ type: "iap-products", productIds });
  if (!result.ok) return storeFailure(result);
  const list = Array.isArray(result.data) ? result.data : [];
  return {
    ok: true,
    value: list.filter(
      (p): p is StoreProduct =>
        Boolean(p) && typeof p.productId === "string" && typeof p.displayPrice === "string",
    ),
  };
}

/** 결제 창이 떠 있는 동안 기다린다 — 사용자가 결제를 마치는 시간이라 넉넉히 둔다. */
export async function nativeStorePurchase(productId: string, accountToken: string): Promise<StoreResult<StoreProof> | null> {
  if (!supportsStorePurchase()) return null;
  const result = await request({ type: "iap-purchase", productId, accountToken }, { timeoutMs: 15 * 60_000 });
  if (!result.ok) return storeFailure(result);
  return isProof(result.data) ? { ok: true, value: result.data } : { ok: false, message: STORE_FALLBACK };
}

/**
 * sync: 사용자가 「구매 복원」을 눌렀을 때만 true — 셸이 스토어와 먼저 동기화한다(인증 창이 뜰 수 있어 자동 재시도에서는 false).
 */
export async function nativeStoreRestore({ sync = false }: { sync?: boolean } = {}): Promise<StoreResult<StoreProof[]> | null> {
  if (!supportsStorePurchase()) return null;
  const result = await request({ type: "iap-restore", sync }, { timeoutMs: sync ? 5 * 60_000 : 120_000 });
  if (!result.ok) return storeFailure(result);
  return { ok: true, value: (Array.isArray(result.data) ? result.data : []).filter(isProof) };
}

/**
 * 서버가 받아들인 거래를 마친다. 마쳤으면 true. 실패·응답 없음이면 false — 구매는 서버에 이미 반영됐지만 스토어 거래는
 * 미완료로 남는다(안드로이드는 3일 안에 마치지 않으면 환불된다). 부른 쪽이 알리고, 앱이 다시 열릴 때 이어서 마친다
 * (lib/storePurchase.ts 의 resumeUnfinishedPurchases).
 */
export async function nativeStoreFinish(proofs: string[]): Promise<boolean> {
  if (!supportsStorePurchase()) return false;
  if (proofs.length === 0) return true;
  const result = await request({ type: "iap-finish", proofs }, { timeoutMs: 60_000 });
  return result.ok;
}

// ── 서버 푸시(브리지 판 4) ──

/** `push-token` 을 처리하는 셸의 최소 판 수(native-bridge.ts 의 BRIDGE_VERSION). */
const PUSH_TOKEN_SHELL_VERSION = 4;

/** Expo 푸시 토큰. 셸 밖·구버전·알림 권한 없음이면 null(권한은 묻지 않는다). */
export async function nativePushToken(): Promise<string | null> {
  const shell = getNativeShell();
  // 판 수를 안 실은 셸도 이 메시지를 모르는 셸이다(`undefined < 4` 는 false 라 그냥 비교하면 통과한다).
  if (!shell || typeof shell.version !== "number" || shell.version < PUSH_TOKEN_SHELL_VERSION) return null;
  const result = await request({ type: "push-token" }, { timeoutMs: 30_000 });
  const token = (result.data as { token?: unknown } | undefined)?.token;
  return result.ok && typeof token === "string" && token.length > 0 ? token : null;
}
