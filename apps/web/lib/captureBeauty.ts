"use client";

import { useSyncExternalStore } from "react";
import { beautySupported } from "@/lib/beautyGpu";

/*
  촬영 기본 보정. 촬영할 때는 늘 켠다 — 끄는 단추는 없다(2026-12-05 「뽀샤시는 언제나 켜지도록 해 촬영할 때는」).
  처음(2026-12-03)에는 켬/끔 단추를 두고 끈 값을 이 기기에 기억했다. 그때 남은 「끔」 기록은 이제 읽지 않는다.
  이 기기가 보정을 못 그리면(WebGL2 없음·미리보기 실패) 끔이다 — 미리보기와 저장이 함께 원본이어야 한다.
*/

const listeners = new Set<() => void>();
/** 미리보기가 보정을 못 그렸다. 이 탭에서는 셔터도 보정 없이 찍는다(disableCaptureBeauty). */
let previewFailed = false;

/** 지금 찍으면 보정이 들어가는가. 미리보기와 셔터가 같은 답을 본다. */
export function isCaptureBeautyOn() {
  if (typeof window === "undefined") return false;
  return !previewFailed && beautySupported();
}

/**
 * 미리보기가 보정을 그리지 못했다(WebGL 컨텍스트를 못 만들었거나 잃음). 셔터는 다른 렌더러를 쓰므로 그대로 두면
 * 「화면은 원본, 저장은 보정」이 된다(2026-12-03 릴리스 #642 Codex 리뷰). 이 탭에서는 보정을 끈다. 다음에 앱을 열면 다시 시도한다.
 */
export function disableCaptureBeauty() {
  if (previewFailed) return;
  previewFailed = true;
  listeners.forEach((listener) => listener());
}

/** 시험용. */
export function resetCaptureBeautyForTest() {
  previewFailed = false;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 지금 보정을 입혀 찍는가. 서버 렌더에서는 false. */
export function useCaptureBeautyOn(): boolean {
  return useSyncExternalStore(subscribe, isCaptureBeautyOn, () => false);
}
