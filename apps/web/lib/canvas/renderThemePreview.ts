"use client";

import { canvasToBlob } from "@/lib/canvas/toBlob";
import { FRAME_LAYOUTS } from "@/constants/frameLayouts";
import { createCanvas2d } from "@/lib/canvas/canvas2d";
import { loadImage } from "@/lib/canvas/loaders";
import { drawCover, traceCellShape, withCell, type CellGeometry } from "@/lib/canvas/draw";
import { drawThemeComponents, loadComponentImages } from "@/lib/canvas/themeOverlay";
import { DEFAULT_CELL_RADIUS } from "@/lib/frameCells";
import type { ThemeBackground, ThemeExportJson } from "@/lib/types/themeEditor";

function normalizeHexColor(input?: string) {
  const cleaned = (input ?? "").trim().replace(/^#/, "");
  const hex = cleaned.replace(/[^0-9a-fA-F]/g, "").slice(0, 6).toLowerCase();
  if (hex.length === 3) {
    return hex
      .split("")
      .map((c) => `${c}${c}`)
      .join("");
  }
  return hex.padEnd(6, "0");
}

function getPreviewBackgroundColor(background?: ThemeBackground) {
  if (background?.type === "COLOR") {
    return normalizeHexColor(background.value);
  }

  return "111827";
}

/** 프레임 바깥 모서리 반지름(프레임 원본 좌표). 편집 캔버스(`CanvasStage`)가 그리는 값과 같다. */
const FRAME_CORNER = { type: "RECT", cornerRadius: 60 } as const;

/**
 * 프리뷰 PNG 의 긴 변 상한(px).
 *
 * 프레임 원본 해상도로 구우면 안 된다. `FRAME_LAYOUTS` 는 4000x6000(24MP)까지 가는데
 * 그 크기를 무손실 PNG 로 구우면 배경 사진이 깔린 순간 10MB 를 넘고, 업로드 상한이
 * 10MB(`MAX_UPLOAD_BYTES`, 서버 `PresignedUploadRequest.fileSize` 의 maximum 과 같다)라
 * presign 요청이 나가지도 못한 채 **프레임 저장 전체**가 실패했다.
 * 이건 목록에 걸리는 썸네일이라 원본 해상도가 필요한 자리가 아니다.
 */
export const PREVIEW_MAX_EDGE = 1600;

export async function renderThemePreviewPng(theme: ThemeExportJson) {
  const layout = FRAME_LAYOUTS[theme.frameId];
  // 좌표계는 프레임 원본 그대로 두고 캔버스만 줄인다. 아래 그리기 코드가 쓰는 값이
  // 전부 layout 좌표라 손댈 곳이 없고, 24MP 캔버스를 잡지 않으니 iOS 사파리의 캔버스
  // 면적 상한(넘으면 그림이 통째로 비는)에도 걸리지 않는다.
  const scale = Math.min(
    1,
    PREVIEW_MAX_EDGE / Math.max(layout.totalWidth, layout.totalHeight),
  );
  const { canvas, ctx } = createCanvas2d(
    Math.round(layout.totalWidth * scale),
    Math.round(layout.totalHeight * scale),
  );
  // ⚠️ 이 아래로 canvas.width/height 를 좌표로 쓰면 안 된다 — 이미 축소된 실제 픽셀이라
  // 그림이 프레임의 일부만 차지하게 된다. 좌표는 layout.totalWidth/totalHeight 를 쓴다.
  ctx.scale(scale, scale);

  const frameRect = { x: 0, y: 0, width: layout.totalWidth, height: layout.totalHeight };
  const bg = getPreviewBackgroundColor(theme.background);
  ctx.fillStyle = `#${bg}`;
  traceCellShape(ctx, frameRect, FRAME_CORNER);
  ctx.fill();

  // IMAGE 배경: 색 위, 슬롯 아래에 cover로 깐다.
  if (theme.background?.type === "IMAGE" && theme.background.url) {
    try {
      const bgImg = await loadImage(theme.background.url);
      ctx.save();
      traceCellShape(ctx, frameRect, FRAME_CORNER);
      ctx.clip();
      ctx.globalAlpha = Math.min(1, Math.max(0, theme.background.opacity ?? 1));
      drawCover(
        ctx,
        bgImg,
        bgImg.naturalWidth || bgImg.width || 1,
        bgImg.naturalHeight || bgImg.height || 1,
        frameRect,
      );
      ctx.restore();
    } catch {}
  }

  // 그릴 칸 — 자유 사진 칸(P5)이면 그 모양(회전·둥근 사각·타원), 아니면 고정 레이아웃 칸. CanvasStage 와 같다.
  const cells: CellGeometry[] =
    theme.cells?.length === 4
      ? theme.cells
      : layout.slots.map((slot) => ({ ...slot, rotation: 0, shape: { type: "RECT", cornerRadius: DEFAULT_CELL_RADIUS } }));

  // 칸은 뚫어 둔다. 보여 주는 쪽이 그 아래에 사진(예시·참가자 본인)을 깔면 합성과 같은 순서가 된다 —
  // 칸 위 글자·스티커가 사진 위에 남는다. 회색으로 칠해 구우면 첫 화면이 빈 와이어프레임처럼 보였다.
  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  ctx.fillStyle = "#000";
  cells.forEach((cell) =>
    withCell(ctx, cell, (local) => {
      traceCellShape(ctx, local, cell.shape);
      ctx.fill();
    }),
  );
  ctx.restore();

  drawThemeComponents(ctx, theme.components, await loadComponentImages(theme.components));
  // 누끼(`theme.cellCutouts`)는 여기서 그리지 않는다 — composeFrame.ts 의 같은 주석 참고.

  return canvasToBlob(canvas);
}
