/**
 * 촬영 기본 보정(2026-12-03 QA 「너무 쌩이라 찍기 힘들다」). 피부결을 살짝 고르고(가장자리를 지키는 bilateral) 중간톤을
 * 밝게 올린다. 라이브 미리보기와 저장할 사진이 **같은 셰이더**를 탄다.
 *
 * 값은 2026-12-03 조사(Codex)가 크롬 720p 영상으로 실측한 시작값 그대로다 — 5×5 bilateral(공간 σ 1.6, 색 σ 0.10)을
 * 28% 섞고, 중간톤 +0.10, 노출 ×1.025, 채도 ×1.03. 그 실측에서 셰이더 한 번이 업로드 포함 평균 약 1ms, 30fps 유지,
 * 그린 픽셀과 저장 PNG 가 0 차이였다. 얼굴만 골라 보정(얼굴 인식 모델)은 하지 않는다 — 모델 다운로드가 약 19MB 이고
 * 첫 추론이 4초가 넘었다. 그래서 화면 전체에 약하게 건다. 얼굴형·눈 크기는 건드리지 않는다.
 *
 * 해상도가 달라도 같은 느낌이 나게 샘플 간격을 짧은 변 720px 기준으로 늘린다(미리보기는 작고 저장은 크다).
 * WebGL2 가 없거나 실패하면 보정을 끈다 — 미리보기와 저장을 함께. 「화면은 보정, 결과는 원본」이 되지 않게.
 */

import { isSoftwareGl } from "@/lib/softwareGl";

const VERTEX = `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  uv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 outColor;
uniform sampler2D source;
uniform vec2 stepUv;
const float SPATIAL = 1.6;
const float RANGE = 0.10;
const float SMOOTH_MIX = 0.28;
const float LIFT = 0.10;
const float EXPOSURE = 1.025;
const float SATURATION = 1.03;
void main() {
  // 그림의 위가 화면의 위로 오게 뒤집어 읽는다(텍스처 0행 = 원본 맨 위).
  vec2 p = vec2(uv.x, 1.0 - uv.y);
  vec3 center = texture(source, p).rgb;
  vec3 sum = vec3(0.0);
  float weight = 0.0;
  for (int y = -2; y <= 2; y++) {
    for (int x = -2; x <= 2; x++) {
      vec2 offset = vec2(float(x), float(y));
      vec3 sampleColor = texture(source, p + offset * stepUv).rgb;
      vec3 diff = sampleColor - center;
      float w = exp(-dot(offset, offset) / (2.0 * SPATIAL * SPATIAL)) * exp(-dot(diff, diff) / (2.0 * RANGE * RANGE));
      sum += sampleColor * w;
      weight += w;
    }
  }
  vec3 color = mix(center, sum / weight, SMOOTH_MIX);
  color = color + LIFT * color * (1.0 - color);
  color *= EXPOSURE;
  float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = vec3(luma) + (color - vec3(luma)) * SATURATION;
  outColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}`;

/** 짧은 변이 이만큼일 때 샘플 간격이 1px 이다. 더 크면 간격을 늘려 같은 범위를 덮는다. */
const BASE_SHORT_SIDE = 720;

export type BeautyRenderer = {
  canvas: HTMLCanvasElement;
  /** `source` 전체를 캔버스 크기(width×height)로 그린다. 크기가 다르면 캔버스를 맞춘다. */
  draw: (source: TexImageSource, width: number, height: number) => boolean;
  dispose: () => void;
};

export function createBeautyRenderer(canvas: HTMLCanvasElement): BeautyRenderer | null {
  if (typeof WebGL2RenderingContext === "undefined") return null;
  try {
    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      // GPU 없이 소프트웨어로 그리는 WebGL(SwiftShader 등)이면 만들지 않는다 — 매 프레임 25탭 셰이더를 CPU 가 돌려
      // 미리보기와 셔터가 멎는다(2026-12-03 CI 크롬에서 한 컷이 5초 넘게 안 찍혔다). 그런 기기는 보정 없이 찍는다.
      failIfMajorPerformanceCaveat: true,
    });
    if (!gl) return null;
    if (isSoftwareGl(gl)) {
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      return null;
    }
    const shaders = [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, FRAGMENT],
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
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    gl.useProgram(program);
    gl.bindVertexArray(gl.createVertexArray());
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform1i(gl.getUniformLocation(program, "source"), 0);
    const stepLocation = gl.getUniformLocation(program, "stepUv");
    const maxSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;

    return {
      canvas,
      draw(source, width, height) {
        if (gl.isContextLost() || width < 1 || height < 1 || width > maxSize || height > maxSize) return false;
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        const stepPx = Math.max(1, Math.min(width, height) / BASE_SHORT_SIDE);
        gl.uniform2f(stepLocation, stepPx / width, stepPx / height);
        gl.viewport(0, 0, width, height);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        return gl.getError() === gl.NO_ERROR;
      },
      dispose() {
        gl.deleteTexture(texture);
        gl.deleteProgram(program);
        shaders.forEach((shader) => gl.deleteShader(shader));
      },
    };
  } catch {
    return null;
  }
}

/** undefined: 아직, false: 이 기기는 못 씀. */
let captureRenderer: BeautyRenderer | false | undefined;

function sharedRenderer() {
  if (captureRenderer === undefined) {
    captureRenderer = typeof document === "undefined" ? false : createBeautyRenderer(document.createElement("canvas")) ?? false;
  }
  return captureRenderer || null;
}

/** 이 기기에서 기본 보정을 쓸 수 있는가(WebGL2). 못 쓰면 보정 단추를 숨기고 끈 채로 찍는다. */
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
  if (!renderer.draw(target, target.width, target.height)) {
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
