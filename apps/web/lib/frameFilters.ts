import {
  DEFAULT_FOURCUT_FILTER,
  FOURCUT_FILTER_DEFINITIONS,
  type FourcutFilterId,
} from "@harucut/shared";
import type { Rect } from "@/lib/canvas/draw";
import { applyLutGpu, type Lut } from "@/lib/lutGpu";

export type { FourcutFilterId };
export { DEFAULT_FOURCUT_FILTER };

/*
  보정은 전부 **색 표(3D LUT)** 하나로 입힌다(2026-12-03 「꾸미기에 필터 같은 거 고도화」).

  예전에는 미리보기는 CSS filter, 크롬 저장은 `ctx.filter`, 아이폰 저장은 같은 단계를 픽셀에 따로 굽는 세 갈래였다.
  CSS 로 못 하는 색(혈색·필름 톤처럼 채널끼리 섞이는 것)은 넣을 수가 없었고, 갈래가 셋이라 기기마다 색이 갈릴 틈도
  셋이었다. 이제 보정마다 "이 색은 이 색으로" 를 적은 17×17×17 표를 만들고, 미리보기·서버로 올리는 칸·비회원 합성이
  모두 그 표를 같은 보간(삼선형)으로 입힌다 — GPU(lib/lutGpu.ts)가 되면 GPU, 안 되면 CPU 로. 둘은 ±2 안에서 같다.

  표는 아래 색 함수로 만든다. 남의 LUT 파일을 싣지 않는다 — 라이선스·용량(.cube 한 장 약 1MB) 걱정이 없고,
  색은 이 파일에서 고친다.
*/

type Rgb = [number, number, number];

/** 0..255 → 0..255. 한 단계 끝날 때마다 자르고 반올림한다(예전 8비트 굽기와 같은 꼴). */
type ColorStep = (rgb: Rgb) => Rgb;

const clamp255 = (value: number) => Math.min(255, Math.max(0, Math.round(value)));
const settle = ([r, g, b]: Rgb): Rgb => [clamp255(r), clamp255(g), clamp255(b)];

// 휘도 계수. 같은 값인데 스펙이 grayscale 과 saturate(feColorMatrix)에 자릿수를 달리 적었다.
const GRAYSCALE_LUMA = [0.2126, 0.7152, 0.0722] as const;
const SATURATE_LUMA = [0.213, 0.715, 0.072] as const;

/* ---- 예전 네 보정: W3C filter-effects 정의 그대로(크롬 ctx.filter 실측과 ±2, frameFilters.test.ts) ---- */

const brightness = (amount: number): ColorStep => ([r, g, b]) => [r * amount, g * amount, b * amount];
const contrast = (amount: number): ColorStep => (rgb) =>
  rgb.map((value) => value * amount + 127.5 * (1 - amount)) as Rgb;
function matrixSaturate(luma: readonly [number, number, number], s: number): ColorStep {
  const [lr, lg, lb] = luma;
  return ([r, g, b]) => [
    (lr + (1 - lr) * s) * r + (lg - lg * s) * g + (lb - lb * s) * b,
    (lr - lr * s) * r + (lg + (1 - lg) * s) * g + (lb - lb * s) * b,
    (lr - lr * s) * r + (lg - lg * s) * g + (lb + (1 - lb) * s) * b,
  ];
}
const saturate = (amount: number) => matrixSaturate(SATURATE_LUMA, amount);
const grayscale = matrixSaturate(GRAYSCALE_LUMA, 0);

/* ---- 새 보정: 0..1 로 생각하는 색 연산 ---- */

/** 0..1 공간 함수를 0..255 단계로 감싼다. */
const unit = (fn: (rgb: Rgb) => Rgb): ColorStep => (rgb) =>
  fn(rgb.map((value) => value / 255) as Rgb).map((value) => value * 255) as Rgb;
/** 중간톤을 들어 올린다(끝값은 그대로). */
const midLift = (amount: number) => unit((rgb) => rgb.map((c) => c + amount * c * (1 - c)) as Rgb);
/** S 곡선. 0 이면 그대로, 1 이면 smoothstep. */
const sCurve = (amount: number) => unit((rgb) => rgb.map((c) => c + amount * (c * c * (3 - 2 * c) - c)) as Rgb);
/** 검정을 띄우고 흰색을 누른다(바랜 느낌). */
const fade = (black: number, white: number) => unit((rgb) => rgb.map((c) => black + c * (white - black)) as Rgb);
/** 채널별 곱·더하기. */
const tint = (mul: Rgb, add: Rgb = [0, 0, 0]) => unit((rgb) => rgb.map((c, i) => c * mul[i] + add[i]) as Rgb);
/** 그림자(어두운 곳)에만 색을 더한다. */
const shadowTint = (add: Rgb) =>
  unit((rgb) => {
    const shade = (1 - (rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722)) ** 2;
    return rgb.map((c, i) => c + add[i] * shade) as Rgb;
  });

const FILTER_STEPS: Record<FourcutFilterId, readonly ColorStep[]> = {
  NONE: [],
  BRIGHT: [brightness(1.14), saturate(1.04), contrast(1.02)],
  // 예전 뽀샤시에는 blur(0.45px) 가 붙어 있었다. 크롬 `ctx.filter` 도 1px 미만은 번지게 하지 않아(실측, 크롬 151)
  // 저장본에는 원래 없던 효과라 뺐다.
  SOFT: [brightness(1.08), contrast(0.94), saturate(0.92)],
  // 혈색: 중간톤을 올리고 빨강·초록을 조금 더해 살빛이 붉게 돈다.
  PEACH: [midLift(0.14), tint([1.035, 1.0, 0.975], [0.012, 0.004, 0.012]), saturate(1.06)],
  // 맑게: 조금 밝고 푸른 쪽, 채도 조금 올림, 약한 대비.
  CLEAR: [brightness(1.05), tint([0.97, 1.0, 1.045]), saturate(1.1), sCurve(0.15)],
  // 필름: 부드러운 대비 + 바랜 검정 + 따뜻한 쪽 + 채도 내림.
  FILM: [sCurve(0.3), fade(0.04, 0.96), tint([1.04, 1.0, 0.9], [0.008, 0.004, 0.03]), saturate(0.88)],
  // 빈티지: 채도를 크게 내리고 많이 띄운다. 그림자에 누런 녹색.
  VINTAGE: [saturate(0.68), fade(0.09, 0.93), shadowTint([0.035, 0.02, -0.03]), sCurve(0.18)],
  "B&W": [grayscale],
};

export type FourcutFilterOption = {
  id: FourcutFilterId;
  label: string;
  description: string;
};

export const FOURCUT_FILTERS: FourcutFilterOption[] = FOURCUT_FILTER_DEFINITIONS.map((definition) => ({
  ...definition,
}));

export function getFourcutFilterOption(filterId: FourcutFilterId) {
  return FOURCUT_FILTERS.find((filter) => filter.id === filterId) ?? FOURCUT_FILTERS[0];
}

/** 한 색을 보정한다(표를 만들 때·시험에서). */
export function filterColor(filterId: FourcutFilterId, rgb: Rgb): Rgb {
  return FILTER_STEPS[filterId].reduce<Rgb>((color, step) => settle(step(color)), rgb);
}

/*
  격자 17. 처음엔 33 이었는데 실제 폰(갤럭시 A32, 2026-12-03)에서 표 7개를 만드는 데 0.8~1.3초가 걸려, 꾸미기에 들어가며
  보정 견본 8개를 그릴 때 화면이 1.1초 멎었다(긴 작업 1130ms 실측). 17 이면 계산이 약 7분의 1이다.
  보간 오차(색 전체를 5단계 간격으로 대조): 33 은 최대 3/255·평균 0.3, 17 은 최대 5/255·평균 0.5 — 사진에서 구분되지
  않는다. 미리보기와 저장본은 같은 표를 쓰므로 둘 사이 차이는 그대로 없다.
*/
const LUT_SIZE = 17;
const luts = new Map<FourcutFilterId, Lut>();

/** 보정의 색 표. NONE 은 null. 한 번 만들면 기억한다(17³ 표 하나 약 20KB). */
export function getFourcutLut(filterId: FourcutFilterId): Lut | null {
  if (FILTER_STEPS[filterId].length === 0) return null;
  const cached = luts.get(filterId);
  if (cached) return cached;
  const size = LUT_SIZE;
  const data = new Uint8Array(size * size * size * 4);
  const scale = 255 / (size - 1);
  let offset = 0;
  for (let b = 0; b < size; b += 1) {
    for (let g = 0; g < size; g += 1) {
      for (let r = 0; r < size; r += 1) {
        const [outR, outG, outB] = filterColor(filterId, [r * scale, g * scale, b * scale]);
        data[offset] = outR;
        data[offset + 1] = outG;
        data[offset + 2] = outB;
        data[offset + 3] = 255;
        offset += 4;
      }
    }
  }
  const lut = { size, data };
  luts.set(filterId, lut);
  return lut;
}

/** CPU 삼선형 보간. GPU 셰이더(lib/lutGpu.ts)와 같은 격자 해석이다. 알파는 건드리지 않는다. */
export function applyLutCpu(pixels: Uint8ClampedArray, { size, data }: Lut) {
  const last = size - 1;
  const step = last / 255;
  const plane = size * size;
  for (let i = 0; i < pixels.length; i += 4) {
    const fr = pixels[i] * step;
    const fg = pixels[i + 1] * step;
    const fb = pixels[i + 2] * step;
    const r0 = Math.min(Math.floor(fr), last - 1);
    const g0 = Math.min(Math.floor(fg), last - 1);
    const b0 = Math.min(Math.floor(fb), last - 1);
    const dr = fr - r0;
    const dg = fg - g0;
    const db = fb - b0;
    const base = r0 + g0 * size + b0 * plane;
    const c000 = base * 4;
    const c100 = c000 + 4;
    const c010 = c000 + size * 4;
    const c110 = c010 + 4;
    const c001 = c000 + plane * 4;
    const c101 = c001 + 4;
    const c011 = c001 + size * 4;
    const c111 = c011 + 4;
    for (let channel = 0; channel < 3; channel += 1) {
      const x00 = data[c000 + channel] + (data[c100 + channel] - data[c000 + channel]) * dr;
      const x10 = data[c010 + channel] + (data[c110 + channel] - data[c010 + channel]) * dr;
      const x01 = data[c001 + channel] + (data[c101 + channel] - data[c001 + channel]) * dr;
      const x11 = data[c011 + channel] + (data[c111 + channel] - data[c011 + channel]) * dr;
      const y0 = x00 + (x10 - x00) * dg;
      const y1 = x01 + (x11 - x01) * dg;
      pixels[i + channel] = y0 + (y1 - y0) * db;
    }
  }
}

/** 픽셀 묶음에 보정을 입힌다(그 자리에서). 미리보기·저장 모두 이 함수 하나를 지난다. */
export function applyFilterToImageData(image: ImageData, filterId: FourcutFilterId) {
  const lut = getFourcutLut(filterId);
  if (!lut) return;
  if (applyLutGpu(image, lut, applyLutCpu)) return;
  applyLutCpu(image.data, lut);
}

/**
 * 캔버스에 **이미 그려진** 사진 칸에 보정을 입힌다. 사진을 그린 직후, 꾸밈을 얹기 전에 부른다 — 꾸밈까지 물들지 않게.
 *
 * `rect` 는 지금 변환 기준 좌표다. `getImageData` 는 변환을 안 타므로 장치 픽셀로 옮겨 **그 칸만** 읽는다 —
 * 예산 배율(`ctx.scale`)이 걸린 16MP 합성 캔버스를 칸마다 통째로 훑지 않는다. 변환은 배율·이동만 본다
 * (호출처 둘 다 회전이 없다).
 */
export function applyFilterPixels(ctx: CanvasRenderingContext2D, rect: Rect, filterId: FourcutFilterId) {
  if (FILTER_STEPS[filterId].length === 0) return;

  const { a, d, e, f } = ctx.getTransform();
  const left = Math.round(rect.x * a + e);
  const top = Math.round(rect.y * d + f);
  const width = Math.round((rect.x + rect.width) * a + e) - left;
  const height = Math.round((rect.y + rect.height) * d + f) - top;
  if (width < 1 || height < 1) return;
  const image = ctx.getImageData(left, top, width, height);
  applyFilterToImageData(image, filterId);
  ctx.putImageData(image, left, top);
}
