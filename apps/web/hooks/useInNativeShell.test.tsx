/**
 * 「앱 안인가」를 읽는 훅. 마이페이지 알림 칸·촬영 화면의 허용 안내·알림 켜기 칸이 같이 쓴다.
 * 서버에서는 늘 false 다 — 서버가 그린 것과 브라우저의 첫 렌더가 같아야 하이드레이션이 어긋나지 않는다.
 */
import { renderHook } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { subscribeNever, useInNativeShell } from "@/hooks/useInNativeShell";
import { enterShell, leaveShell } from "@/tests/nativeShell";

afterEach(() => {
  leaveShell();
});

function Probe() {
  return <span>{useInNativeShell() ? "shell" : "browser"}</span>;
}

it("브라우저에서는 false 다", () => {
  expect(renderHook(() => useInNativeShell()).result.current).toBe(false);
});

it("앱 셸 안에서는 true 다", () => {
  enterShell();

  expect(renderHook(() => useInNativeShell()).result.current).toBe(true);
});

it("표식만 있고 메시지 통로가 없으면 셸이 아니다", () => {
  enterShell();
  delete window.ReactNativeWebView;

  expect(renderHook(() => useInNativeShell()).result.current).toBe(false);
});

it("서버 렌더는 셸 안이어도 false 로 그린다", () => {
  enterShell();

  expect(renderToString(<Probe />)).toContain("browser");
});

it("빈 구독은 부를 수 있는 해제 함수를 돌려준다", () => {
  const unsubscribe = subscribeNever();

  expect(typeof unsubscribe).toBe("function");
  expect(unsubscribe()).toBeUndefined();
});
