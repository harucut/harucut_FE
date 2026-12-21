/**
 * 화면에 붙이지 않는 작업용 2D 캔버스를 만든다 — 만들고, 크기를 주고, 컨텍스트를 얻는 세 줄.
 *
 * 크기는 **부른 쪽이 정수로 정해서** 넘긴다. 내림이냐 반올림이냐가 자리마다 이유가 있어
 * (예산에 맞춘 캔버스는 내림 — `canvasBudget.ts`) 여기서 대신 고르지 않는다.
 */
type Canvas2d = { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D };

/** 2D 컨텍스트를 못 얻으면 null. 실패가 「이 파일은 못 바꾼다」로 이어지는 자리에서 쓴다. */
export function createCanvas2dOrNull(
  width: number,
  height: number,
  settings?: CanvasRenderingContext2DSettings,
): Canvas2d | null {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const ctx = settings ? canvas.getContext("2d", settings) : canvas.getContext("2d");
  return ctx ? { canvas, ctx } : null;
}

/** 2D 컨텍스트를 못 얻으면 던진다. */
export function createCanvas2d(width: number, height: number): Canvas2d {
  const created = createCanvas2dOrNull(width, height);
  if (!created) throw new Error("2d context not available");
  return created;
}
