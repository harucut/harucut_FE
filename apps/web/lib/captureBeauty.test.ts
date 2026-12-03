import { act, renderHook } from "@testing-library/react";
import { disableCaptureBeauty, isCaptureBeautyOn, resetCaptureBeautyForTest, setCaptureBeauty, useCaptureBeauty } from "@/lib/captureBeauty";

/*
  촬영 기본 보정 켬/끔(2026-12-03). 기본은 켬, 끈 사람은 이 기기에서 계속 끈 채로. 보정을 못 그리는 기기는 늘 끔 —
  미리보기와 저장이 함께 원본이어야 한다(lib/beautyGpu.ts).
*/
let mockSupported = true;
jest.mock("@/lib/beautyGpu", () => ({ beautySupported: () => mockSupported }));

beforeEach(() => {
  mockSupported = true;
  window.localStorage.clear();
  resetCaptureBeautyForTest();
});

it("처음에는 켜져 있다", () => {
  expect(isCaptureBeautyOn()).toBe(true);
});

it("끄면 기억하고, 화면도 바로 바뀐다", () => {
  const { result } = renderHook(() => useCaptureBeauty());
  expect(result.current).toEqual({ supported: true, on: true });

  act(() => setCaptureBeauty(false));

  expect(result.current.on).toBe(false);
  expect(isCaptureBeautyOn()).toBe(false);
  expect(window.localStorage.getItem("harucut:capture-beauty")).toBe("off");
});

it("보정을 못 그리는 기기는 켜 둔 값이어도 끔이다", () => {
  mockSupported = false;
  expect(isCaptureBeautyOn()).toBe(false);
  const { result } = renderHook(() => useCaptureBeauty());
  expect(result.current).toEqual({ supported: false, on: false });
});

it("미리보기가 보정을 못 그리면 셔터도 보정 없이 찍고 단추를 숨긴다 — 고른 값은 남긴다", () => {
  const { result } = renderHook(() => useCaptureBeauty());
  expect(result.current).toEqual({ supported: true, on: true });

  act(() => disableCaptureBeauty());

  expect(result.current).toEqual({ supported: false, on: false });
  expect(isCaptureBeautyOn()).toBe(false);
  expect(window.localStorage.getItem("harucut:capture-beauty")).toBeNull();
});
