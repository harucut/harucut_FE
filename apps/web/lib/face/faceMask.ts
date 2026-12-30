import type { FaceShape } from "@/lib/face/faceTracker";

/*
  얼굴 모양대로 보정 자리를 그린다. 보정 셰이더(lib/beautyGpu.ts)가 읽는 그림이고, 채널마다 뜻이 다르다.
  - 빨강: 매끈하게 할 피부. 얼굴 윤곽 안에서 눈·눈썹·입술·코를 뺀 곳.
  - 초록: 그 얼굴 폭 ÷ 그림 폭(매끈하게 할 반경).
  - 파랑: 밝힐 자리. 얼굴 안은 가득, 바깥으로 갈수록 옅다. 셰이더가 바깥에서는 살빛만 골라 목·귀까지 잇는다.
*/

// MediaPipe 얼굴 메시(478점)의 번호.
const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
const LEFT_EYE = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246];
const RIGHT_EYE = [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466];
const LIPS = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185];
const LEFT_BROW = [70, 63, 105, 66, 107, 55, 65, 52, 53, 46];
const RIGHT_BROW = [336, 296, 334, 293, 300, 276, 283, 282, 295, 285];
const NOSE = [168, 193, 122, 196, 3, 51, 49, 48, 64, 98, 97, 2, 326, 327, 294, 278, 279, 281, 248, 419, 351, 417];
const FEATURES = [LEFT_EYE, RIGHT_EYE, LIPS, LEFT_BROW, RIGHT_BROW, NOSE];
const CHEEK_LEFT = 234;
const CHEEK_RIGHT = 454;

/** 마스크 폭 상한. 셰이더가 늘려 읽으며(선형 보간) 가장자리가 부드러워진다. */
const MASK_MAX_WIDTH = 320;

/** 밝힐 자리의 바깥 끝과 안쪽 끝(얼굴 윤곽의 배수), 그 사이 겹 수. */
const TONE_OUTER = 1.7;
const TONE_INNER = 0.8;
const TONE_STEPS = 12;
/** 얼굴 윤곽(1.0)에서의 파랑 값. 셰이더가 안과 바깥을 이 값으로 가른다. */
export const TONE_AT_OVAL = (TONE_OUTER - 1) / (TONE_OUTER - TONE_INNER);

let layer: HTMLCanvasElement | undefined;

/**
 * `target` 에 그린다. 그림(`width`×`height`)과 같은 비율이고 폭은 MASK_MAX_WIDTH 까지. 얼굴이 없으면 false(그리지 않는다).
 *
 * `ctx.filter` 는 쓰지 않는다 — 사파리·아이폰 웹뷰가 무시한다. 부드러운 가장자리는 겹쳐 그리기와 셰이더가 만든다.
 */
export function drawFaceMask(target: HTMLCanvasElement, faces: readonly FaceShape[], width: number, height: number): boolean {
  if (faces.length === 0) return false;
  const scale = Math.min(1, MASK_MAX_WIDTH / width);
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  layer ??= document.createElement("canvas");
  for (const canvas of [target, layer]) {
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
  }
  // 매 프레임 텍스처로 올린다 — 이 표시가 없으면 GPU 에 그렸다가 다시 읽어 온다.
  const ctx = target.getContext("2d", { willReadFrequently: true });
  const layerCtx = layer.getContext("2d", { willReadFrequently: true });
  if (!ctx || !layerCtx) return false;
  ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);
  // 얼굴이 겹치면 채널마다 센 쪽을 남긴다.
  ctx.globalCompositeOperation = "lighten";

  const path = (c: CanvasRenderingContext2D, points: Float32Array, ids: readonly number[], grow: number) => {
    let cx = 0;
    let cy = 0;
    for (const id of ids) {
      cx += (points[id * 2] * w) / ids.length;
      cy += (points[id * 2 + 1] * w) / ids.length;
    }
    c.beginPath();
    ids.forEach((id, index) => {
      const x = cx + (points[id * 2] * w - cx) * grow;
      const y = cy + (points[id * 2 + 1] * w - cy) * grow;
      if (index === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    });
    c.closePath();
  };

  for (const { points, strength } of faces) {
    const faceWidth = Math.hypot(
      (points[CHEEK_RIGHT * 2] - points[CHEEK_LEFT * 2]) * w,
      (points[CHEEK_RIGHT * 2 + 1] - points[CHEEK_LEFT * 2 + 1]) * w,
    );
    for (let step = 1; step <= TONE_STEPS; step += 1) {
      ctx.fillStyle = `rgb(0, 0, ${Math.round((step / TONE_STEPS) * strength * 255)})`;
      path(ctx, points, OVAL, TONE_OUTER - ((TONE_OUTER - TONE_INNER) * step) / TONE_STEPS);
      ctx.fill();
    }
    // 얼굴마다 따로 그려 눈·입을 뺀다 — 한 장에 그리면 앞 얼굴의 구멍이 뒤 얼굴 피부까지 뚫는다.
    layerCtx.globalCompositeOperation = "source-over";
    layerCtx.clearRect(0, 0, w, h);
    layerCtx.fillStyle = `rgb(${Math.round(strength * 255)}, ${Math.round(Math.min(1, faceWidth / w) * 255)}, 0)`;
    path(layerCtx, points, OVAL, 0.96);
    layerCtx.fill();
    layerCtx.globalCompositeOperation = "destination-out";
    layerCtx.fillStyle = "#000";
    layerCtx.strokeStyle = "#000";
    layerCtx.lineJoin = "round";
    layerCtx.lineWidth = Math.max(2 * scale, faceWidth * 0.025);
    for (const ids of FEATURES) {
      path(layerCtx, points, ids, 1.13);
      layerCtx.fill();
      layerCtx.stroke();
    }
    ctx.drawImage(layer, 0, 0);
  }
  return true;
}
