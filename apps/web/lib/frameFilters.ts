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

/*
  색 계산 2판(2026-12-06 「꾸미기 보정도 찾아서 고도화」). 1판은 brightness·saturate 같은 채널별 곱이라
  밝게는 창·흰옷·피부가 하얗게 날아가고(피부 8.8%), 피치·필름은 배경까지 누렇게, 빈티지는 얼굴이 잿빛이 됐다.
  뽀샤시는 기본·맑게와 거의 구분이 안 됐다. 한국인 인물 데모 18장에 1판·2판을 실제로 입혀 잰 값과 비교판은
  2026-12-06 「꾸미기 보정 개선안 비교」 아티팩트에 있다.

  2판은 CIELAB 에서 고친다.
  - 밝기: 점 7개를 지나는 단조 곡선. 흰색 앞에서 부드럽게 눌러 날아가지 않는다(곡선은 끝까지 오르기만 한다).
  - 색: 채도·그림자/밝은 곳 색 얹기. 이미 진한 색은 채도를 덜 올린다.
  - 피부색 보호: 피부 근처 색(색상각·채도·밝기로 고른 부드러운 가중치)은 위 색 대신 보정마다 정한 살빛으로 간다.
    얼굴 인식이 아니다 — 같은 색의 배경도 같이 보호된다.
  - 표시 범위 밖으로 나가는 색은 채널마다 자르지 않고 채도를 줄여 안으로 들인다.
  모두 색 → 색 함수라 그대로 표 한 장에 굽힌다. 렌더러·보간·격자는 1판과 같다.
*/

const clamp = (value: number, low = 0, high = 1) => Math.max(low, Math.min(high, value));
const mix = (from: number, to: number, t: number) => from + (to - from) * t;
const smooth = (edge0: number, edge1: number, value: number) => {
  const t = clamp((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
};

/* ---- sRGB ↔ CIELAB(D65) ---- */

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toEncoded = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const labF = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
const labFInverse = (t: number) => (t > 6 / 29 ? t * t * t : 3 * (6 / 29) ** 2 * (t - 4 / 29));

function rgbToLab(rgb: Rgb): Rgb {
  const [r, g, b] = rgb.map((c) => toLinear(c / 255));
  const x = labF((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047);
  const y = labF(0.2126729 * r + 0.7151522 * g + 0.072175 * b);
  const z = labF((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** Lab → 선형 sRGB(0..1 밖일 수 있다). */
function labToLinear([l, a, b]: Rgb): Rgb {
  const fy = (l + 16) / 116;
  const x = 0.95047 * labFInverse(fy + a / 500);
  const y = labFInverse(fy);
  const z = 1.08883 * labFInverse(fy - b / 200);
  return [
    3.2404542 * x - 1.5371385 * y - 0.4985314 * z,
    -0.969266 * x + 1.8760108 * y + 0.041556 * z,
    0.0556434 * x - 0.2040259 * y + 1.0572252 * z,
  ];
}

/** 같은 밝기·색상각에서 채도만 줄여 표시 범위 안으로 들인다. 경계의 85% 부터 부드럽게 누른다. */
function gamutMap(l: number, a: number, b: number): Rgb {
  const fits = (rgb: Rgb) => rgb.every((c) => c >= 0 && c <= 1);
  let low = 0;
  let high = 3;
  for (let i = 0; i < 16; i += 1) {
    const middle = (low + high) / 2;
    if (fits(labToLinear([l, a * middle, b * middle]))) low = middle;
    else high = middle;
  }
  const knee = 0.85 * low;
  const room = Math.max(0.15 * low, 1e-6);
  const scale = 1 <= knee ? 1 : knee + room * (1 - Math.exp(-(1 - knee) / room));
  return labToLinear([l, a * scale, b * scale]).map((c) => toEncoded(clamp(c)) * 255) as Rgb;
}

/** 피부 근처 색이면 1 에 가깝다. 붉은~노란 색상각, 너무 연하지도 진하지도 않은 채도, 중간 밝기. */
function skinWeight([l, a, b]: Rgb) {
  const hue = (Math.atan2(b, a) * 180) / Math.PI;
  const chroma = Math.hypot(a, b);
  return (
    smooth(0, 18, hue) * (1 - smooth(75, 105, hue)) *
    smooth(3, 10, chroma) * (1 - smooth(55, 80, chroma)) *
    smooth(12, 30, l) * (1 - smooth(90, 99, l))
  );
}

/* ---- 보정마다의 값 ---- */

type Recipe = {
  /** TONE_X 에서의 출력 밝기(0..1). */
  tone: readonly number[];
  /** 채도 배율. 1 보다 크면 이미 진한 색은 덜 올린다. */
  saturation: number;
  /** 그림자·밝은 곳에 얹는 a*·b*. */
  shadow: [number, number];
  highlight: [number, number];
  /** 피부: [a*·b* 배율, a* 더하기, b* 더하기]. */
  skin: [number, number, number];
};

const TONE_X = [0, 0.12, 0.3, 0.5, 0.7, 0.85, 1] as const;
const SKIN_PROTECT = 0.96;

const RECIPES: Record<Exclude<FourcutFilterId, "NONE">, Recipe> = {
  // 밝게: 중간을 올리고 흰색 앞에서 눌러 날아가지 않게. 피부는 붉거나 누렇게 짙어지지 않는다.
  BRIGHT: { tone: [0, 0.16, 0.38, 0.6, 0.79, 0.895, 0.985], saturation: 1.045, shadow: [0, 0], highlight: [0, 0], skin: [1, 0, -0.4] },
  // 뽀샤시: 검정을 띄운 파스텔, 대비를 낮추고 중립색은 살짝 보랏빛. 피부 혈색은 남긴다.
  SOFT: { tone: [0.075, 0.235, 0.4, 0.57, 0.71, 0.81, 0.955], saturation: 0.78, shadow: [3, -3], highlight: [1.5, -2.5], skin: [0.99, 0.4, -1.1] },
  // 피치: 노랑은 누르고 피부 분홍(혈색)을 올린다.
  PEACH: { tone: [0.012, 0.145, 0.345, 0.55, 0.745, 0.87, 0.982], saturation: 1.025, shadow: [2.5, -1.5], highlight: [2.8, 0.8], skin: [1.02, 2.6, -0.9] },
  // 맑게: 또렷한 곡선, 피부 밖 그림자·밝은 곳만 푸르게.
  CLEAR: { tone: [0, 0.105, 0.3, 0.54, 0.76, 0.89, 0.988], saturation: 1.1, shadow: [-1.7, -4.5], highlight: [-0.7, -3.8], skin: [1.01, 0.1, -0.8] },
  // 필름: 짙은 중간톤, 청록 그림자·크림빛 밝은 곳, 바랜 검정. 피부는 누렇게 가지 않는다.
  FILM: { tone: [0.045, 0.105, 0.25, 0.455, 0.665, 0.8, 0.945], saturation: 0.82, shadow: [-2.8, -4], highlight: [2, 7], skin: [0.98, 0.6, 0.6] },
  // 빈티지: 배경은 크게 바래고 누렇게, 피부 색은 지킨다(1판은 얼굴이 잿빛이었다).
  VINTAGE: { tone: [0.085, 0.18, 0.335, 0.49, 0.65, 0.79, 0.925], saturation: 0.62, shadow: [3, 2], highlight: [2, 7.5], skin: [0.94, 1, 1] },
  // 흑백: 얼굴을 조금 밝히는 중간 대비, 흰색은 부드럽게.
  "B&W": { tone: [0.015, 0.11, 0.29, 0.53, 0.76, 0.89, 0.98], saturation: 0, shadow: [0, 0], highlight: [0, 0], skin: [0, 0, 0] },
};

/** 단조 3차 에르미트 곡선의 점마다 기울기(내부는 가중 조화평균 — 꺾이거나 되돌아가지 않는다). */
function toneSlopes(tone: readonly number[]) {
  const secants = TONE_X.slice(1).map((x, i) => (tone[i + 1] - tone[i]) / (x - TONE_X[i]));
  const inner = secants.slice(1).map((next, i) => {
    const prev = secants[i];
    if (prev * next <= 0) return 0;
    const h0 = TONE_X[i + 1] - TONE_X[i];
    const h1 = TONE_X[i + 2] - TONE_X[i + 1];
    const w1 = 2 * h1 + h0;
    const w2 = h1 + 2 * h0;
    return (w1 + w2) / (w1 / prev + w2 / next);
  });
  return [secants[0], ...inner, secants[secants.length - 1]];
}

const SLOPES = new Map(Object.values(RECIPES).map((recipe) => [recipe, toneSlopes(recipe.tone)]));

function applyTone(x: number, recipe: Recipe) {
  let i = 0;
  while (i < TONE_X.length - 2 && x > TONE_X[i + 1]) i += 1;
  const h = TONE_X[i + 1] - TONE_X[i];
  const t = clamp((x - TONE_X[i]) / h);
  const t2 = t * t;
  const t3 = t2 * t;
  const m = SLOPES.get(recipe)!;
  return (
    (2 * t3 - 3 * t2 + 1) * recipe.tone[i] +
    (t3 - 2 * t2 + t) * h * m[i] +
    (-2 * t3 + 3 * t2) * recipe.tone[i + 1] +
    (t3 - t2) * h * m[i + 1]
  );
}

/** 한 색을 보정한다(표를 만들 때·시험에서). 반올림은 마지막 한 번. */
export function filterColor(filterId: FourcutFilterId, rgb: Rgb): Rgb {
  if (filterId === "NONE") return rgb;
  const recipe = RECIPES[filterId];
  const lab = rgbToLab(rgb);
  const [l, a, b] = lab;
  const skin = skinWeight(lab);
  const u = l / 100;
  const outL = applyTone(u, recipe) * 100;

  if (filterId === "B&W") {
    const lifted = clamp(outL + 1.8 * skin * 4 * u * (1 - u), 0, 100);
    const gray = Math.round(clamp(toEncoded(labFInverse((lifted + 16) / 116))) * 255);
    return [gray, gray, gray];
  }

  const shadow = (1 - smooth(0.12, 0.65, u)) * (0.35 + 0.65 * smooth(0, 0.12, u));
  const highlight = smooth(0.35, 0.9, u);
  const saturation =
    recipe.saturation > 1
      ? 1 + (recipe.saturation - 1) * (1 - 0.45 * smooth(35, 90, Math.hypot(a, b)))
      : recipe.saturation;
  const gradedA = a * saturation + recipe.shadow[0] * shadow + recipe.highlight[0] * highlight;
  const gradedB = b * saturation + recipe.shadow[1] * shadow + recipe.highlight[1] * highlight;
  const [skinScale, skinA, skinB] = recipe.skin;
  const protect = skin * SKIN_PROTECT;
  return gamutMap(
    outL,
    mix(gradedA, a * skinScale + skinA, protect),
    mix(gradedB, b * skinScale + skinB, protect),
  ).map((c) => Math.round(clamp(c, 0, 255))) as Rgb;
}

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
  if (filterId === "NONE") return null;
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
  if (filterId === "NONE") return;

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
