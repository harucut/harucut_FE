"use client";

import { useSyncExternalStore } from "react";
import { beautySupported } from "@/lib/beautyGpu";

/*
  촬영 기본 보정 켬/끔(2026-12-03). 기본은 켬 — QA 「너무 쌩이라 찍기 힘들다」. 끈 사람은 다음 촬영에도 끈 채로 둔다
  (이 기기에 기억). 이 기기가 보정을 못 그리면(WebGL2 없음) 늘 끔이고 단추도 없다.
*/

const STORAGE_KEY = "harucut:capture-beauty";
const listeners = new Set<() => void>();
/** localStorage 를 못 쓰는 기기(사생활 보호 등)에서 이번 세션만 기억하는 값. */
let memory: boolean | null = null;
/** 미리보기가 보정을 못 그렸다. 이 탭에서는 셔터도 보정 없이 찍는다(disableCaptureBeauty). */
let previewFailed = false;

/** 이 기기에서 지금 보정을 쓸 수 있는가. */
function captureBeautySupported() {
  return !previewFailed && beautySupported();
}

function readPreference() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

/** 지금 찍으면 보정이 들어가는가. 미리보기와 셔터가 같은 답을 본다. */
export function isCaptureBeautyOn() {
  if (typeof window === "undefined") return false;
  return (memory ?? readPreference()) && captureBeautySupported();
}

/**
 * 미리보기가 보정을 그리지 못했다(WebGL 컨텍스트를 못 만들었거나 잃음). 셔터는 다른 렌더러를 쓰므로 그대로 두면
 * 「화면은 원본, 저장은 보정」이 된다(2026-12-03 릴리스 #642 Codex 리뷰). 이 탭에서는 보정을 끄고 단추도 숨긴다 —
 * 사용자가 고른 값(켬)은 지우지 않는다. 다음에 앱을 열면 다시 시도한다.
 */
export function disableCaptureBeauty() {
  if (previewFailed) return;
  previewFailed = true;
  listeners.forEach((listener) => listener());
}

/** 시험용. */
export function resetCaptureBeautyForTest() {
  previewFailed = false;
  memory = null;
}

export function setCaptureBeauty(on: boolean) {
  try {
    window.localStorage.setItem(STORAGE_KEY, on ? "on" : "off");
  } catch {
    // 기억하지 못해도 이번 화면에서는 바뀐 값으로 동작하게 알린다.
    memory = on;
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** [지원하는가, 켜져 있는가]. 서버 렌더에서는 둘 다 false. */
export function useCaptureBeauty(): { supported: boolean; on: boolean } {
  const supported = useSyncExternalStore(subscribe, captureBeautySupported, () => false);
  const on = useSyncExternalStore(subscribe, isCaptureBeautyOn, () => false);
  return { supported, on };
}
