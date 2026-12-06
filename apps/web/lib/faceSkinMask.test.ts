import { detectFaces, drawSkinMask, faceBeautyReady, trackFaces } from "@/lib/faceSkinMask";

/*
  얼굴 피부 보정(2026-12-06). 모델을 받기 전에는 미리보기·셔터 모두 얼굴 보정 없이 — 둘이 같은 상태를 본다.
*/
jest.mock("@/lib/canvas/personCutout", () => ({ MEDIAPIPE_WASM_BASE: "/wasm" }));

it("모델을 받기 전에는 얼굴을 찾지 않는다 — 미리보기와 셔터가 함께 얼굴 보정 없이", () => {
  expect(faceBeautyReady()).toBe(false);
  expect(trackFaces(document.createElement("video"))).toBeNull();
  expect(detectFaces(document.createElement("canvas"))).toBeNull();
});

it("얼굴이 없으면 마스크를 그리지 않는다", () => {
  const canvas = document.createElement("canvas");
  expect(drawSkinMask(canvas, [], 640, 480)).toBe(false);
  // 점이 모자란 얼굴(윤곽을 못 그림)도 없는 셈이다.
  expect(drawSkinMask(canvas, [[{ x: 0.5, y: 0.5 }]], 640, 480)).toBe(false);
});
