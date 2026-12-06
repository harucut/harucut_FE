"use client";

import type { FaceLandmarker } from "@mediapipe/tasks-vision";
import { MEDIAPIPE_WASM_BASE } from "@/lib/canvas/personCutout";

/*
  촬영 피부 보정의 얼굴 찾기(2026-12-06 「스노우처럼 얼굴에 맞춰 밝게, 잡티도 가려지게」).

  얼굴의 점 478개(MediaPipe Face Landmarker, Apache-2.0)로 **피부 마스크**를 만든다 — 얼굴 윤곽 안에서
  눈·눈썹·입술·코를 뺀 곳. 보정 셰이더(lib/beautyGpu.ts)는 이 마스크 안만 매끈하게 한다. 화면 전체를 흐리면
  얼굴이 뭉개졌다(2026-12-05 사용자 「너무 얼굴이 무너지는데」).

  2026-12-05 Codex 실습(한국인 데모 사진 19장, 크롬)에서 고른 방법이다. 같은 실습에서 GPUPixel·GPUImage·MagicCamera 와
  비교해 인공 점 8개의 진하기를 가장 많이 줄였고(평균 52.6%, 나머지는 7.5% 이하) 눈·입·코 음영은 남았다.
  CPU 추론으로 얼굴 둘에 한 번 약 22ms(M4 데스크톱 기준). 폰 속도는 아직 재지 않았다.

  모델은 처음 촬영 화면에서 받는다(wasm 은 누끼와 같은 것, 모델 3.76MB). 받기 전이나 못 받으면 얼굴 보정 없이 찍는다 —
  미리보기와 셔터가 같은 상태를 본다(faceBeautyReady).

  미리보기는 영상 모드(앞 프레임을 따라감)로, 셔터는 찍은 한 장을 그대로 본다(이미지 모드). 찍은 사진은 잘리고
  거울상이라 영상의 추적을 이어 쓰면 엉뚱한 곳을 본다 — 그래서 모델을 둘 만든다(모델 파일은 한 번만 받는다).
*/

const FACE_MODEL_URL =
  process.env.NEXT_PUBLIC_FACE_LANDMARKER_URL?.trim() ||
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

export type FacePoint = { x: number; y: number };
/** 얼굴 하나의 점 478개. 좌표는 0..1(그림 폭·높이 기준). */
export type FaceLandmarks = readonly FacePoint[];

type Landmarkers = { video: FaceLandmarker; image: FaceLandmarker };

let loading: Promise<Landmarkers | null> | null = null;
let ready: Landmarkers | null = null;
/** 영상 모드는 시각이 늘 늘어야 한다. */
let lastVideoTime = 0;

/** 모델을 받아 둔다. 실패하면 이 페이지에서는 얼굴 보정 없이 찍는다(새로고침하면 다시 시도). */
export function preloadFaceBeauty(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  loading ??= (async () => {
    const vision = await import("@mediapipe/tasks-vision");
    const [fileset, model] = await Promise.all([
      vision.FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_BASE),
      fetch(FACE_MODEL_URL).then(async (response) => {
        if (!response.ok) throw new Error(`face model ${response.status}`);
        return new Uint8Array(await response.arrayBuffer());
      }),
    ]);
    const make = (runningMode: "VIDEO" | "IMAGE") =>
      vision.FaceLandmarker.createFromOptions(fileset, {
        // GPU 는 누끼 모델에서 빈 결과를 줬다(lib/canvas/personCutout.ts). 실습도 CPU 가 더 빨랐다(22ms vs 72ms).
        baseOptions: { modelAssetBuffer: model, delegate: "CPU" },
        runningMode,
        // 단체 사진에서 일부만 보정되면 한 장 안에서 피부가 갈린다. 네 컷 칸에 들어오는 얼굴 수의 넉넉한 상한.
        numFaces: 8,
        minFaceDetectionConfidence: 0.4,
        minFacePresenceConfidence: 0.4,
        outputFaceBlendshapes: false,
        outputFacialTransformationMatrixes: false,
      });
    const [video, image] = await Promise.all([make("VIDEO"), make("IMAGE")]);
    ready = { video, image };
    return ready;
  })().catch(() => null);
  return loading.then(Boolean);
}

/** 얼굴 보정을 지금 쓸 수 있는가. 미리보기와 셔터가 같은 답을 본다. */
export function faceBeautyReady() {
  return ready !== null;
}

/** 미리보기 영상에서 얼굴을 찾는다(앞 프레임을 따라간다). 준비 전이면 null. */
export function trackFaces(video: HTMLVideoElement): FaceLandmarks[] | null {
  if (!ready) return null;
  lastVideoTime = Math.max(lastVideoTime + 1, performance.now());
  try {
    return ready.video.detectForVideo(video, lastVideoTime).faceLandmarks;
  } catch {
    return null;
  }
}

/** 찍은 한 장에서 얼굴을 찾는다. 준비 전이면 null. */
export function detectFaces(image: HTMLCanvasElement): FaceLandmarks[] | null {
  if (!ready) return null;
  try {
    return ready.image.detect(image).faceLandmarks;
  } catch {
    return null;
  }
}

/* ---- 마스크 ---- */

// MediaPipe 얼굴 메시(478점)의 번호. 윤곽과 빼낼 곳(눈·눈썹·입술·코).
const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
const LEFT_EYE = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246];
const RIGHT_EYE = [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466];
const LIPS = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185];
const LEFT_BROW = [70, 63, 105, 66, 107, 55, 65, 52, 53, 46];
const RIGHT_BROW = [336, 296, 334, 293, 300, 276, 283, 282, 295, 285];
const NOSE = [168, 193, 122, 196, 3, 51, 49, 48, 64, 98, 97, 2, 326, 327, 294, 278, 279, 281, 248, 419, 351, 417];
const FEATURES = [LEFT_EYE, RIGHT_EYE, LIPS, LEFT_BROW, RIGHT_BROW, NOSE];
/** 얼굴 폭 양 끝(볼). */
const CHEEK_LEFT = 234;
const CHEEK_RIGHT = 454;

/** 마스크 폭 상한. 셰이더가 늘려 읽으며(선형 보간) 가장자리가 부드러워진다. */
export const MASK_MAX_WIDTH = 320;

/**
 * 피부 마스크를 `target` 에 그린다. 빨강 = 피부(0..255), 초록 = 그 얼굴 폭 ÷ 그림 폭(보정 반경에 쓴다).
 * 그림 크기(`width`×`height`)와 같은 비율로, 폭은 MASK_MAX_WIDTH 까지. 얼굴이 없으면 false(그리지 않는다).
 *
 * `ctx.filter` 는 쓰지 않는다 — 사파리·아이폰 웹뷰가 무시한다. 부드러운 가장자리는 셰이더가 만든다.
 */
export function drawSkinMask(
  target: HTMLCanvasElement,
  faces: readonly FaceLandmarks[],
  width: number,
  height: number,
): boolean {
  const usable = faces.filter((face) => face.length > CHEEK_RIGHT);
  if (usable.length === 0) return false;
  const scale = Math.min(1, MASK_MAX_WIDTH / width);
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  target.width = w;
  target.height = h;
  const ctx = target.getContext("2d");
  const layer = document.createElement("canvas");
  layer.width = w;
  layer.height = h;
  const layerCtx = layer.getContext("2d");
  if (!ctx || !layerCtx) return false;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);

  const path = (c: CanvasRenderingContext2D, face: FaceLandmarks, ids: readonly number[], grow: number) => {
    const points = ids.map((id) => [face[id].x * w, face[id].y * h]);
    const cx = points.reduce((sum, [x]) => sum + x, 0) / points.length;
    const cy = points.reduce((sum, [, y]) => sum + y, 0) / points.length;
    c.beginPath();
    points.forEach(([x, y], index) => {
      const px = cx + (x - cx) * grow;
      const py = cy + (y - cy) * grow;
      if (index === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    });
    c.closePath();
  };

  for (const face of usable) {
    const faceWidth = Math.hypot((face[CHEEK_RIGHT].x - face[CHEEK_LEFT].x) * w, (face[CHEEK_RIGHT].y - face[CHEEK_LEFT].y) * h);
    // 얼굴마다 따로 그려 눈·입을 뺀다 — 한 장에 그리면 앞 얼굴의 구멍이 뒤 얼굴 피부까지 뚫는다.
    layerCtx.globalCompositeOperation = "source-over";
    layerCtx.clearRect(0, 0, w, h);
    layerCtx.fillStyle = `rgb(255, ${Math.round(Math.min(1, faceWidth / w) * 255)}, 0)`;
    path(layerCtx, face, OVAL, 0.96);
    layerCtx.fill();
    layerCtx.globalCompositeOperation = "destination-out";
    layerCtx.fillStyle = "#000";
    layerCtx.strokeStyle = "#000";
    layerCtx.lineJoin = "round";
    layerCtx.lineWidth = Math.max(2 * scale, faceWidth * 0.025);
    for (const ids of FEATURES) {
      path(layerCtx, face, ids, 1.13);
      layerCtx.fill();
      layerCtx.stroke();
    }
    ctx.drawImage(layer, 0, 0);
  }
  return true;
}
