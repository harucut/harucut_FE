/**
 * 보정은 색 표(3D LUT) 하나로 미리보기·저장 모두에 입힌다(2026-12-03). 색 계산은 2판(2026-12-06) — 피부색을 지키고
 * 밝은 곳을 날리지 않는다. 1판은 크롬 `ctx.filter` 와 같은 색이었는데, 밝게가 피부를 하얗게 날리고 빈티지가 얼굴을
 * 잿빛으로 만들어 사용자 요청으로 바꿨다(lib/frameFilters.ts 「색 계산 2판」).
 */
import {
  applyFilterPixels,
  applyLutCpu,
  filterColor,
  FOURCUT_FILTERS,
  getFourcutLut,
} from "@/lib/frameFilters";

type Rgb = [number, number, number];

/** 픽셀 버퍼만 가진 가짜 2D 컨텍스트. jsdom 캔버스에는 픽셀이 없다. */
function pixelCanvas(
  width: number,
  height: number,
  transform = { a: 1, d: 1, e: 0, f: 0 },
) {
  const pixels = new Uint8ClampedArray(width * height * 4);
  const reads: number[][] = [];

  const ctx = {
    getTransform: () => ({ ...transform, b: 0, c: 0 }),
    getImageData(x: number, y: number, w: number, h: number) {
      reads.push([x, y, w, h]);
      const data = new Uint8ClampedArray(w * h * 4);
      for (let row = 0; row < h; row += 1) {
        const from = ((y + row) * width + x) * 4;
        data.set(pixels.subarray(from, from + w * 4), row * w * 4);
      }
      return { data, width: w, height: h };
    },
    putImageData(
      image: { data: Uint8ClampedArray; width: number; height: number },
      x: number,
      y: number,
    ) {
      for (let row = 0; row < image.height; row += 1) {
        const rowBytes = image.width * 4;
        pixels.set(
          image.data.subarray(row * rowBytes, (row + 1) * rowBytes),
          ((y + row) * width + x) * 4,
        );
      }
    },
  };

  return { ctx: ctx as unknown as CanvasRenderingContext2D, pixels, reads };
}

function fill(pixels: Uint8ClampedArray, rgba: number[]) {
  for (let i = 0; i < pixels.length; i += 4) pixels.set(rgba, i);
}

function rgbAt(pixels: Uint8ClampedArray, index: number): Rgb {
  return [pixels[index * 4], pixels[index * 4 + 1], pixels[index * 4 + 2]];
}

// 허용치 안의 채널은 기대값으로 바꿔 둔다 — 실패하면 벗어난 채널만 diff 에 남는다.
function within2(actual: Rgb, expected: Rgb) {
  return actual.map((value, channel) =>
    Math.abs(value - expected[channel]) <= 2 ? expected[channel] : value,
  );
}

const SKIN: Rgb = [224, 172, 140];
const COLOR_FILTERS = FOURCUT_FILTERS.map((filter) => filter.id).filter(
  (id) => id !== "NONE" && id !== "B&W",
);

describe("보정 목록", () => {
  it("기본·밝게·뽀샤시·피치·맑게·필름·빈티지·흑백 순서다", () => {
    expect(FOURCUT_FILTERS.map((filter) => filter.label)).toEqual([
      "기본", "밝게", "뽀샤시", "피치", "맑게", "필름", "빈티지", "흑백",
    ]);
  });

  it("기본은 표가 없고, 나머지는 모두 피부색을 바꾼다", () => {
    expect(getFourcutLut("NONE")).toBeNull();
    for (const { id } of FOURCUT_FILTERS.filter((filter) => filter.id !== "NONE")) {
      expect(filterColor(id, SKIN)).not.toEqual(SKIN);
    }
  });

  // GPU 셰이더와 CPU 가 같은 표를 같은 격자 해석으로 읽는다. 격자점에서는 색 함수 그대로여야 한다.
  it.each(FOURCUT_FILTERS.filter((filter) => filter.id !== "NONE").map((filter) => filter.id))(
    "%s 표를 보간하면 색 함수와 ±2 안에서 같다",
    (id) => {
      const lut = getFourcutLut(id)!;
      const samples: Rgb[] = [[0, 0, 0], [255, 255, 255], [224, 172, 140], [30, 90, 200], [128, 128, 128], [250, 20, 120]];
      const pixels = new Uint8ClampedArray(samples.flatMap((rgb) => [...rgb, 255]));
      applyLutCpu(pixels, lut);
      samples.forEach((rgb, index) => {
        const want = filterColor(id, rgb);
        expect(within2(rgbAt(pixels, index), want)).toEqual(want);
      });
    },
  );
});

describe("색 계산 2판", () => {
  it("밝게는 밝은 살빛도 하얗게 날리지 않는다", () => {
    const [r, g, b] = filterColor("BRIGHT", SKIN);
    expect(r).toBeLessThan(255);
    expect(r + g + b).toBeGreaterThan(224 + 172 + 140);
  });

  it.each(COLOR_FILTERS)("%s 는 살빛을 살빛으로 둔다 — 잿빛·누런빛으로 가지 않는다", (id) => {
    const [r, g, b] = filterColor(id, SKIN);
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
    expect(r - b).toBeGreaterThan(60);
  });

  it("흑백은 회색이다", () => {
    for (const rgb of [SKIN, [255, 0, 0], [30, 90, 200]] as Rgb[]) {
      const [r, g, b] = filterColor("B&W", rgb);
      expect(g).toBe(r);
      expect(b).toBe(r);
    }
  });

  it("검정에서 흰색까지 밝기가 되돌아가지 않는다", () => {
    for (const id of FOURCUT_FILTERS.map((filter) => filter.id)) {
      let previous = -1;
      for (let value = 0; value <= 255; value += 5) {
        const [r, g, b] = filterColor(id, [value, value, value]);
        const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        expect(luma).toBeGreaterThanOrEqual(previous - 1);
        previous = luma;
      }
    }
  });
});

describe("applyFilterPixels", () => {
  it.each(FOURCUT_FILTERS.filter((filter) => filter.id !== "NONE").map((filter) => filter.id))(
    "%s 는 알파를 건드리지 않는다",
    (filterId) => {
      const { ctx, pixels } = pixelCanvas(1, 1);
      pixels.set([...SKIN, 128]);

      applyFilterPixels(ctx, { x: 0, y: 0, width: 1, height: 1 }, filterId);

      expect(pixels[3]).toBe(128);
    },
  );

  it("고른 칸만 읽고 고친다 — 칸 밖(테두리·배경)은 그대로다", () => {
    const { ctx, pixels, reads } = pixelCanvas(4, 4);
    fill(pixels, [255, 0, 0, 255]);

    applyFilterPixels(ctx, { x: 1, y: 1, width: 2, height: 2 }, "B&W");

    expect(reads).toEqual([[1, 1, 2, 2]]);
    for (let index = 0; index < 16; index += 1) {
      const inside = [5, 6, 9, 10].includes(index);
      expect(rgbAt(pixels, index)).toEqual(inside ? filterColor("B&W", [255, 0, 0]) : [255, 0, 0]);
    }
  });

  // 합성 캔버스는 넓이 예산 때문에 ctx.scale 이 걸려 있다(composeFrame). getImageData 는
  // 변환을 안 타므로, 레이아웃 좌표를 그대로 넘기면 엉뚱한 칸을 굽는다.
  it("ctx.scale 이 걸려 있으면 장치 픽셀로 옮겨 그 칸만 읽는다", () => {
    const { ctx, reads } = pixelCanvas(10, 10, { a: 0.5, d: 0.5, e: 0, f: 0 });

    applyFilterPixels(ctx, { x: 4, y: 2, width: 8, height: 12 }, "SOFT");

    expect(reads).toEqual([[2, 1, 4, 6]]);
  });

  it("NONE 은 픽셀을 읽지도 않는다", () => {
    const { ctx, reads } = pixelCanvas(2, 2);

    applyFilterPixels(ctx, { x: 0, y: 0, width: 2, height: 2 }, "NONE");

    expect(reads).toEqual([]);
  });
});
