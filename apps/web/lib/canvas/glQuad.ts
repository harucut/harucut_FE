/**
 * 화면 전체를 한 번 훑는 WebGL2 셰이더의 부팅 조각 — 촬영 보정(`lib/beautyGpu.ts`)과 색 표(`lib/lutGpu.ts`)가 같이 쓴다.
 *
 * 묶은 것은 정점 셰이더와 프로그램 만들기까지다. 그리는 쪽(패스 수·텍스처·알파·읽어 오기)은 둘이 전부 달라 각자 둔다.
 */

/** 정점 버퍼 없이 삼각형 하나로 화면 전체를 덮는다(`drawArrays(TRIANGLES, 0, 3)`). `uv` 는 0..1 범위가 화면이다. */
const FULLSCREEN_VERTEX = `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  uv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

/** 화면 전체 정점 셰이더에 `fragment` 를 붙인 프로그램. 컴파일·링크가 안 되면 null. */
export function createFullscreenProgram(gl: WebGL2RenderingContext, fragment: string) {
  const shaders = [
    [gl.VERTEX_SHADER, FULLSCREEN_VERTEX],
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
  // 링크가 끝난 셰이더는 지워도 된다 — 프로그램에 붙어 있는 동안은 지움 표시만 되고 프로그램과 함께 사라진다.
  shaders.forEach((shader) => gl.deleteShader(shader));
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}
