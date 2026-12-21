import { act, renderHook } from "@testing-library/react";
import { disableCaptureBeauty, isCaptureBeautyOn, resetCaptureBeautyForTest, useCaptureBeautyOn } from "@/lib/captureBeauty";

/*
  촬영 기본 보정은 늘 켠다(2026-12-05). 보정을 못 그리는 기기는 늘 끔 — 미리보기와 저장이 함께 원본이어야 한다(lib/beautyGpu.ts).
*/
let mockSupported = true;
jest.mock("@/lib/beautyGpu", () => ({ beautySupported: () => mockSupported }));

beforeEach(() => {
  mockSupported = true;
  resetCaptureBeautyForTest();
});

it("보정을 못 그리는 기기는 끔이다", () => {
  mockSupported = false;
  expect(isCaptureBeautyOn()).toBe(false);
  expect(renderHook(() => useCaptureBeautyOn()).result.current).toBe(false);
});

it("미리보기가 보정을 못 그리면 셔터도 보정 없이 찍는다", () => {
  const { result } = renderHook(() => useCaptureBeautyOn());
  expect(result.current).toBe(true);

  act(() => disableCaptureBeauty());

  expect(result.current).toBe(false);
  expect(isCaptureBeautyOn()).toBe(false);
});
