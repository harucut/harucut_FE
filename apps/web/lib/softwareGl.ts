/**
 * 이 WebGL 이 GPU 없이 소프트웨어로 그리는가(SwiftShader·llvmpipe 등).
 *
 * 그런 WebGL 에서 화면 전체 셰이더를 돌리면 CPU 가 다 떠안아 화면이 멎는다 — 2026-12-03 CI 크롬(SwiftShader)에서
 * 촬영 보정 때문에 셔터를 눌러도 5초 넘게 한 컷이 안 찍혔다. `failIfMajorPerformanceCaveat` 만으로는 안 걸렀다(같은 날
 * 실측: SwiftShader 크롬이 그 옵션에도 컨텍스트를 줬다). 그래서 드라이버 이름으로도 본다. 이름을 못 읽으면 GPU 로 본다.
 */
export function isSoftwareGl(gl: WebGLRenderingContext | WebGL2RenderingContext) {
  try {
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? "");
    return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer);
  } catch {
    return false;
  }
}
