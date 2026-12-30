"use client";

import { useSyncExternalStore } from "react";
import { isNativeShell } from "@/lib/nativeBridge";

/** 바뀌지 않는 값을 `useSyncExternalStore` 로 읽을 때 넘기는 빈 구독. */
export const subscribeNever = () => () => {};

const serverSnapshot = () => false;

/**
 * 앱 셸 안인가. 클라이언트에서만 알 수 있다 — 서버 스냅샷을 false 로 두어 하이드레이션이 어긋나지 않게 한다.
 * effect 에서 setState 하면 렌더가 한 번 더 돈다(React Compiler 도 막는다). 셸 여부는 앱이 켜진 뒤로
 * 바뀌지 않으므로 구독은 빈 함수다.
 */
export function useInNativeShell() {
  return useSyncExternalStore(subscribeNever, isNativeShell, serverSnapshot);
}
