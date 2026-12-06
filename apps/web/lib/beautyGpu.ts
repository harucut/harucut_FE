/**
 * 촬영 기본 보정. 라이브 미리보기와 저장할 사진이 **같은 셰이더**를 탄다(화면에서 본 그대로 찍힌다).
 *
 * 두 가지를 한다.
 * 1. 얼굴 피부(2026-12-06): 얼굴을 찾았으면(lib/faceSkinMask.ts) 눈·눈썹·입술·코를 뺀 피부만 매끈하게 하고
 *    작고 어두운 점(잡티)은 더 세게 덮는다. 주변 피부의 **가운데 밝기** 색을 기준으로 평균을 내서, 점 자체가
 *    기준이 되어 스스로를 지키지 않게 한다. 매끈 35%, 잡티 85%, 피부 중간톤 +0.065. 반경은 얼굴 폭의 2.8%.
 *    2026-12-05 Codex 실습에서 고른 값 그대로다(인공 점 8개 진하기 평균 52.6% 줄임, 눈·입·코 음영 유지).
 * 2. 화면 전체(2026-12-03 QA 「너무 쌩이라 찍기 힘들다」): 중간톤 +0.10, 노출 ×1.025, 채도 ×1.03.
 *    예전에는 화면 전체에 피부결 흐림(bilateral 28%)도 걸었는데 얼굴을 못 고르니 배경·머리까지 흐렸다. 이제 흐림은
 *    피부에만 한다.
 *
 * 얼굴을 아직 못 찾았거나(모델 받는 중·실패) 얼굴이 없으면 2 만 한다 — 셔터도 같은 상태를 본다.
 * 미리보기는 작고 저장은 커서, 반경을 그림 짧은 변 720px 기준으로 늘린다 — 같은 얼굴은 같은 정도로 보인다.
 * WebGL2 가 없거나 실패하면 보정을 끈다 — 미리보기와 저장을 함께. 「화면은 보정, 결과는 원본」이 되지 않게.
 */

import { detectFaces, drawSkinMask, type FaceLandmarks } from "@/lib/faceSkinMask";
import { isSoftwareGl } from "@/lib/softwareGl";

const VERTEX = `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  uv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

/*
  1 차: 피부 평균(텍스처 좌표 그대로 — 0행 = 그림 맨 위). 마스크 밖은 원본.
  반경 둘레 8점을 밝기로 줄 세워 가운데 넷의 평균을 기준색으로 삼는다 — 점(어두움)·반사(밝음)가 빠진다.
  그 기준색에 가까운 피부만 모아 평균 낸다(마스크 밖·눈·입은 섞지 않는다).
*/
const MEAN = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 outColor;
uniform sampler2D source;
uniform sampler2D skinMask;
uniform vec2 size;
uniform float radiusScale;
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
void main() {
  vec4 mask = texture(skinMask, uv);
  vec3 center = texture(source, uv).rgb;
  if (mask.r < 0.001) { outColor = vec4(center, 1.0); return; }
  float radius = clamp(mask.g * size.x * 0.028, 2.0 * radiusScale, 8.0 * radiusScale);
  vec2 stepUv = vec2(radius) / size;
  vec3 ring[8];
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.78539816339;
    ring[i] = texture(source, uv + vec2(cos(a), sin(a)) * stepUv).rgb;
  }
  for (int i = 1; i < 8; i++) {
    for (int j = i; j > 0; j--) {
      if (luma(ring[j]) < luma(ring[j - 1])) { vec3 t = ring[j]; ring[j] = ring[j - 1]; ring[j - 1] = t; }
    }
  }
  vec3 reference = (ring[2] + ring[3] + ring[4] + ring[5]) * 0.25;
  vec3 sum = vec3(0.0);
  float total = 0.0;
  for (int y = -2; y <= 2; y++) {
    for (int x = -2; x <= 2; x++) {
      vec2 o = vec2(float(x), float(y));
      vec2 q = uv + o * stepUv * 0.5;
      vec3 s = texture(source, q).rgb;
      vec3 d = s - reference;
      float w = exp(-dot(o, o) / 4.5 - dot(d, d) / 0.02) * smoothstep(0.05, 0.5, texture(skinMask, q).r);
      sum += s * w;
      total += w;
    }
  }
  outColor = vec4(total > 1e-5 ? sum / total : center, 1.0);
}`;

/* 2 차: 화면으로(위아래를 뒤집어 읽는다). 피부는 평균과 섞고, 그다음 화면 전체 톤. */
const FINAL = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 outColor;
uniform sampler2D source;
uniform sampler2D meanTex;
uniform sampler2D skinMask;
uniform bool useFace;
uniform vec2 maskTexel;
const float SMOOTH = 0.35;
const float SPOT = 0.85;
const float SKIN_LIFT = 0.065;
const float LIFT = 0.10;
const float EXPOSURE = 1.025;
const float SATURATION = 1.03;
void main() {
  vec2 p = vec2(uv.x, 1.0 - uv.y);
  vec3 color = texture(source, p).rgb;
  if (useFace) {
    // 마스크를 3×3 으로 한 번 더 번진다 — 얼굴 윤곽·눈가에 보정 경계가 서지 않게(사파리는 ctx.filter 가 없다).
    float mask = 0.0;
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) mask += texture(skinMask, p + vec2(float(x), float(y)) * maskTexel * 1.5).r;
    }
    mask /= 9.0;
    vec3 mean = texture(meanTex, p).rgb;
    float dark = dot(mean - color, vec3(0.2126, 0.7152, 0.0722));
    vec3 skin = mix(color, mean, mix(SMOOTH, SPOT, smoothstep(0.018, 0.075, dark)));
    skin += SKIN_LIFT * skin * (1.0 - skin);
    color = mix(color, clamp(skin, 0.0, 1.0), mask);
  }
  color = color + LIFT * color * (1.0 - color);
  color *= EXPOSURE;
  float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = vec3(luma) + (color - vec3(luma)) * SATURATION;
  outColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}`;

/** 짧은 변이 이만큼일 때 반경이 기준값이다. 더 크면 같은 비율로 늘린다. */
const BASE_SHORT_SIDE = 720;

export type BeautyRenderer = {
  canvas: HTMLCanvasElement;
  /**
   * `source` 전체를 캔버스 크기(width×height)로 그린다. 크기가 다르면 캔버스를 맞춘다.
   * `skinMask` 는 lib/faceSkinMask.ts 의 drawSkinMask 결과(같은 그림 기준). null 이면 얼굴 보정 없이.
   */
  draw: (source: TexImageSource, width: number, height: number, skinMask?: HTMLCanvasElement | null) => boolean;
  dispose: () => void;
};

function compileProgram(gl: WebGL2RenderingContext, fragment: string) {
  const shaders = [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, fragment],
  ].map(([type, source]) => {
    const shader = gl.createShader(type as number);
    if (!shader) return null;
    gl.shaderSource(shader, source as string);
    gl.compileShader(shader);
    return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null;
  });
  const program = gl.createProgram();
  if (!program || shaders.some((shader) => !shader)) return null;
  shaders.forEach((shader) => gl.attachShader(program, shader!));
  gl.linkProgram(program);
  shaders.forEach((shader) => gl.deleteShader(shader));
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}

function makeTexture(gl: WebGL2RenderingContext) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return texture;
}

export function createBeautyRenderer(canvas: HTMLCanvasElement): BeautyRenderer | null {
  if (typeof WebGL2RenderingContext === "undefined") return null;
  try {
    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      // GPU 없이 소프트웨어로 그리는 WebGL(SwiftShader 등)이면 만들지 않는다 — 매 프레임 셰이더를 CPU 가 돌려
      // 미리보기와 셔터가 멎는다(2026-12-03 CI 크롬에서 한 컷이 5초 넘게 안 찍혔다). 그런 기기는 보정 없이 찍는다.
      failIfMajorPerformanceCaveat: true,
    });
    if (!gl) return null;
    if (isSoftwareGl(gl)) {
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      return null;
    }
    const meanProgram = compileProgram(gl, MEAN);
    const finalProgram = compileProgram(gl, FINAL);
    if (!meanProgram || !finalProgram) return null;
    gl.bindVertexArray(gl.createVertexArray());
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    const sourceTexture = makeTexture(gl);
    const maskTexture = makeTexture(gl);
    const meanTexture = makeTexture(gl);
    // 얼굴이 없을 때도 마스크·평균 자리에 1×1 텍스처를 묶어 둔다 — 셰이더가 읽지 않는 분기여도 빈 자리를 오류로 보는
    // 드라이버가 있다(Codex CLI 리뷰 #663). 그러면 draw 가 실패해 그 탭의 보정이 통째로 꺼진다.
    for (const texture of [maskTexture, meanTexture]) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    }
    const meanFramebuffer = gl.createFramebuffer();
    let meanWidth = 0;
    let meanHeight = 0;

    gl.useProgram(meanProgram);
    gl.uniform1i(gl.getUniformLocation(meanProgram, "source"), 0);
    gl.uniform1i(gl.getUniformLocation(meanProgram, "skinMask"), 1);
    const sizeLocation = gl.getUniformLocation(meanProgram, "size");
    const radiusScaleLocation = gl.getUniformLocation(meanProgram, "radiusScale");
    gl.useProgram(finalProgram);
    gl.uniform1i(gl.getUniformLocation(finalProgram, "source"), 0);
    gl.uniform1i(gl.getUniformLocation(finalProgram, "skinMask"), 1);
    gl.uniform1i(gl.getUniformLocation(finalProgram, "meanTex"), 2);
    const useFaceLocation = gl.getUniformLocation(finalProgram, "useFace");
    const maskTexelLocation = gl.getUniformLocation(finalProgram, "maskTexel");
    const maxSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;

    return {
      canvas,
      draw(source, width, height, skinMask) {
        if (gl.isContextLost() || width < 1 || height < 1 || width > maxSize || height > maxSize) return false;
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, sourceTexture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);

        const useFace = Boolean(skinMask && skinMask.width > 0 && skinMask.height > 0);
        if (useFace) {
          gl.activeTexture(gl.TEXTURE1);
          gl.bindTexture(gl.TEXTURE_2D, maskTexture);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, skinMask!);
          gl.activeTexture(gl.TEXTURE2);
          gl.bindTexture(gl.TEXTURE_2D, meanTexture);
          if (meanWidth !== width || meanHeight !== height) {
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
            gl.bindFramebuffer(gl.FRAMEBUFFER, meanFramebuffer);
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, meanTexture, 0);
            meanWidth = width;
            meanHeight = height;
          }
          // 1 차는 평균 텍스처에 그린다. 그동안 그 텍스처를 읽지 않게 2 번 자리에서 뺀다.
          gl.bindTexture(gl.TEXTURE_2D, null);
          gl.bindFramebuffer(gl.FRAMEBUFFER, meanFramebuffer);
          gl.useProgram(meanProgram);
          gl.uniform2f(sizeLocation, width, height);
          gl.uniform1f(radiusScaleLocation, Math.max(1, Math.min(width, height) / BASE_SHORT_SIDE));
          gl.viewport(0, 0, width, height);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, maskTexture);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, meanTexture);

        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.useProgram(finalProgram);
        gl.uniform1i(useFaceLocation, useFace ? 1 : 0);
        if (useFace) gl.uniform2f(maskTexelLocation, 1 / skinMask!.width, 1 / skinMask!.height);
        gl.viewport(0, 0, width, height);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        return gl.getError() === gl.NO_ERROR;
      },
      dispose() {
        [sourceTexture, maskTexture, meanTexture].forEach((texture) => gl.deleteTexture(texture));
        gl.deleteFramebuffer(meanFramebuffer);
        gl.deleteProgram(meanProgram);
        gl.deleteProgram(finalProgram);
      },
    };
  } catch {
    return null;
  }
}

/** undefined: 아직, false: 이 기기는 못 씀. */
let captureRenderer: BeautyRenderer | false | undefined;
let captureMask: HTMLCanvasElement | undefined;

function sharedRenderer() {
  if (captureRenderer === undefined) {
    captureRenderer = typeof document === "undefined" ? false : createBeautyRenderer(document.createElement("canvas")) ?? false;
  }
  return captureRenderer || null;
}

/** 이 기기에서 기본 보정을 쓸 수 있는가(WebGL2). 못 쓰면 보정 없이 찍는다. */
export function beautySupported() {
  return sharedRenderer() !== null;
}

/**
 * 다 그린 2D 캔버스(찍은 한 장)에 보정을 입힌다. 성공하면 true. 실패하면 캔버스는 그대로다.
 * 그린 직후 같은 작업 안에서 되돌려 그린다 — preserveDrawingBuffer 를 끈 WebGL 캔버스도 그 사이에는 남아 있다.
 */
export function applyBeautyToCanvas(target: HTMLCanvasElement): boolean {
  const renderer = sharedRenderer();
  const ctx = target.getContext("2d");
  if (!renderer || !ctx) return false;
  // 찍은 그림에서 얼굴을 다시 찾는다(이미지 모드) — 잘리고 거울상이 된 이 그림 좌표 그대로다.
  const faces: FaceLandmarks[] | null = detectFaces(target);
  captureMask ??= document.createElement("canvas");
  const mask = faces && drawSkinMask(captureMask, faces, target.width, target.height) ? captureMask : null;
  if (!renderer.draw(target, target.width, target.height, mask)) {
    captureRenderer = undefined;
    return false;
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = "copy";
  ctx.drawImage(renderer.canvas, 0, 0);
  ctx.restore();
  return true;
}
