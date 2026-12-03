/**
 * 사진 픽셀에 3D LUT 를 GPU(WebGL2)로 입힌다. 못 쓰면 `null` 을 돌려주고, 부른 쪽이 CPU 로 같은 표를 입힌다.
 *
 * 2026-12-03 조사(Codex, 실측): 자체 WebGL2 3D 텍스처 경로가 크롬 158·WebKit 27.2 둘 다에서 CPU 삼선형
 * 보간 기대값과 최대 1/255 로 맞았고, 1200×1800 한 장을 올리고·입히고·다 읽는 데 약 20~25ms 였다.
 * CPU 로는 같은 일이 수백 ms 라 네 장을 굽는 저장에서 차이가 난다.
 *
 * 입력·출력은 `ImageData` 다. 미리보기·서버로 올리는 칸·비회원 합성 모두 2D 캔버스에 그린 픽셀을 이 함수에
 * 넘기고 돌려받아 다시 놓는다 — 그래서 어느 길이든 같은 표·같은 보간을 탄다.
 *
 * 처음 쓸 때 작은 견본을 CPU 결과와 대조한다. 어긋나면(드라이버·WebView 차이) 그 세션은 GPU 를 쓰지 않는다 —
 * 미리보기와 저장본이 기기에 따라 갈리는 것보다 느린 편이 낫다.
 */

import { isSoftwareGl } from "@/lib/softwareGl";

export type Lut = {
  /** 한 변의 격자 수. */
  size: number;
  /** RGBA8, r 이 가장 빨리 바뀌고 그다음 g, b 순. 알파는 쓰지 않는다. */
  data: Uint8Array;
};

type Renderer = {
  gl: WebGL2RenderingContext;
  canvas: HTMLCanvasElement;
  program: WebGLProgram;
  photo: WebGLTexture;
  table: WebGLTexture;
  sizeLocation: WebGLUniformLocation | null;
  maxTextureSize: number;
  currentLut: Lut | null;
};

const VERTEX = `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  uv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

// 사진 텍스처의 0행이 화면(프레임버퍼)의 0행에 오게 그린다. readPixels 도 0행부터 읽으니 뒤집을 일이 없다.
const FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 uv;
out vec4 outColor;
uniform sampler2D photo;
uniform sampler3D lut3d;
uniform float n;
void main() {
  vec4 c = texture(photo, uv);
  vec3 q = (clamp(c.rgb, 0.0, 1.0) * (n - 1.0) + 0.5) / n;
  outColor = vec4(texture(lut3d, q).rgb, c.a);
}`;

/** undefined: 아직 안 만듦, false: 이 세션은 못 씀. */
let renderer: Renderer | false | undefined;

function compile(gl: WebGL2RenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null;
}

function texture(gl: WebGL2RenderingContext, unit: number, target: number, filter: number) {
  const created = gl.createTexture();
  if (!created) return null;
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(target, created);
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  if (target === gl.TEXTURE_3D) gl.texParameteri(target, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
  return created;
}

function create(): Renderer | null {
  if (typeof document === "undefined" || typeof WebGL2RenderingContext === "undefined") return null;
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2", {
      alpha: true,
      premultipliedAlpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      // 소프트웨어 WebGL 이면 CPU 경로가 오히려 낫다(같은 계산을 두 번 흉내 낼 이유가 없다).
      failIfMajorPerformanceCaveat: true,
    });
    if (!gl) return null;
    if (isSoftwareGl(gl)) {
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      return null;
    }

    const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
    const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
    const program = gl.createProgram();
    if (!vertex || !fragment || !program) return null;
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    gl.useProgram(program);
    gl.disable(gl.DITHER);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(gl.createVertexArray());
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

    // 사진은 화면 픽셀과 1:1 이라 보간하지 않는다. 표는 격자 사이를 삼선형으로 잇는다.
    const photo = texture(gl, 0, gl.TEXTURE_2D, gl.NEAREST);
    const table = texture(gl, 1, gl.TEXTURE_3D, gl.LINEAR);
    if (!photo || !table) return null;
    gl.uniform1i(gl.getUniformLocation(program, "photo"), 0);
    gl.uniform1i(gl.getUniformLocation(program, "lut3d"), 1);

    return {
      gl,
      canvas,
      program,
      photo,
      table,
      sizeLocation: gl.getUniformLocation(program, "n"),
      maxTextureSize: Math.min(
        gl.getParameter(gl.MAX_TEXTURE_SIZE) as number,
        gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number,
      ),
      currentLut: null,
    };
  } catch {
    return null;
  }
}

function run(r: Renderer, image: ImageData, lut: Lut): boolean {
  const { gl, canvas } = r;
  const { width, height } = image;
  if (width < 1 || height < 1 || width > r.maxTextureSize || height > r.maxTextureSize) return false;

  if (r.currentLut !== lut) {
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, r.table);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, lut.size, lut.size, lut.size, 0, gl.RGBA, gl.UNSIGNED_BYTE, lut.data);
    gl.uniform1f(r.sizeLocation, lut.size);
    r.currentLut = lut;
  }

  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, r.photo);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, image.data);
  gl.viewport(0, 0, width, height);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  // preserveDrawingBuffer:false 라도 그린 같은 작업 안에서 읽으면 남아 있다. 따로 읽어 두고 오류가 없을 때만 옮긴다 —
  // 실패하면 부른 쪽이 **원본** 픽셀에 CPU 로 다시 입힌다(2026-12-03 릴리스 #642 Codex 리뷰).
  const out = new Uint8Array(image.data.byteLength);
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, out);
  if (gl.getError() !== gl.NO_ERROR || gl.isContextLost()) {
    r.currentLut = null;
    return false;
  }
  image.data.set(out);
  return true;
}

/** 견본 픽셀: 끝값·회색·피부색·원색. 표가 축 순서를 뒤집어 읽어도 걸리게 채널을 섞는다. */
const PROBE = [
  0, 0, 0, 255, 255, 255, 255, 255, 255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 128, 128, 128, 255,
  224, 172, 140, 255, 30, 90, 200, 128,
];

/**
 * `image` 의 픽셀을 그 자리에서 바꾼다. GPU 로 했으면 true, 못 했으면 false(픽셀은 그대로 — 원본이 남는다).
 * `cpuApply` 는 처음 한 번 GPU 결과를 대조할 CPU 구현이다.
 */
export function applyLutGpu(
  image: ImageData,
  lut: Lut,
  cpuApply: (data: Uint8ClampedArray, lut: Lut) => void,
): boolean {
  if (renderer === false) return false;
  if (renderer === undefined) {
    const created = create();
    if (!created) {
      renderer = false;
      return false;
    }
    const probe = { data: new Uint8ClampedArray(PROBE), width: PROBE.length / 4, height: 1 } as ImageData;
    const expected = new Uint8ClampedArray(PROBE);
    cpuApply(expected, lut);
    const ok = run(created, probe, lut) && probe.data.every((value, index) => Math.abs(value - expected[index]) <= 2);
    if (!ok) {
      created.gl.getExtension("WEBGL_lose_context")?.loseContext();
      renderer = false;
      return false;
    }
    renderer = created;
  }
  if (renderer.gl.isContextLost()) {
    // 다음 호출에 새로 만든다. 이번 장은 CPU 로.
    renderer = undefined;
    return false;
  }
  return run(renderer, image, lut);
}

/** 시험용: 다음 호출에 다시 만든다. */
export function resetLutGpuForTest() {
  renderer = undefined;
}
