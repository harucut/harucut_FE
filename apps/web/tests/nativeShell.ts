import { BRIDGE_VERSION } from "@harucut/shared";
import type { BridgeFailureCode } from "@/lib/nativeBridge";

/**
 * 앱 셸인 척하기 — 시험 전용.
 *
 * 웹은 셸이 문서보다 먼저 심는 표식(`window.__HARUCUT_NATIVE__`)과 메시지 통로
 * (`window.ReactNativeWebView`)가 **둘 다** 있을 때만 셸로 본다(lib/nativeBridge.ts 의
 * getNativeShell). 여기서는 그 둘만 심는다 — 브리지 자체는 목하지 않으므로 프로토콜이 실제로 돈다.
 *
 * 응답까지 스스로 돌려주는 가짜 셸(composeFrame.test 의 installShell)이나 표식만 심는 경우는
 * 그 시험에 둔다.
 */
export type Posted = { type: string; id?: string; [key: string]: unknown };

/**
 * 셸에 들어가고, 셸이 넘겨받는 메시지를 모을 배열을 돌려준다.
 *
 * 판 수를 안 넘기면 지금 셸이 심는 판 수다(`@harucut/shared` 의 `BRIDGE_VERSION`).
 * 옛 앱 바이너리로 최신 웹을 여는 경우는 낮은 값을 넘겨 흉내 낸다 — 웹은 이 숫자로 보낼
 * 메시지를 가른다.
 */
export function enterShell(version: number = BRIDGE_VERSION, platform: "android" | "ios" = "android") {
  const posted: Posted[] = [];
  window.__HARUCUT_NATIVE__ = { version, platform };
  window.ReactNativeWebView = {
    postMessage: (raw: string) => {
      posted.push(JSON.parse(raw) as Posted);
    },
  };
  return posted;
}

export function leaveShell() {
  delete window.__HARUCUT_NATIVE__;
  delete window.ReactNativeWebView;
  delete window.__harucutNativeResolve__;
}

/** 셸이 하듯 결과를 돌려준다. */
export function replyTo(
  posted: Posted[],
  type: string,
  result: { ok: boolean; reason?: string; code?: BridgeFailureCode; data?: unknown },
) {
  const message = posted.find((item) => item.type === type);
  if (!message?.id) throw new Error(`${type} 메시지를 못 찾았다`);
  window.__harucutNativeResolve__?.(message.id, result);
}
