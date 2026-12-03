import { isSoftwareGl } from "@/lib/softwareGl";

/** 드라이버 이름만 돌려주는 가짜 WebGL. */
function fakeGl(renderer: string | null) {
  return {
    RENDERER: 0x1f01,
    getExtension: (name: string) => (name === "WEBGL_debug_renderer_info" && renderer !== null ? { UNMASKED_RENDERER_WEBGL: 0x9246 } : null),
    getParameter: () => renderer ?? "WebKit WebGL",
  } as unknown as WebGL2RenderingContext;
}

it.each([
  "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (LLVM 10.0.0) (0x0000C0DE)), SwiftShader driver)",
  "llvmpipe (LLVM 15.0.7, 256 bits)",
  "Microsoft Basic Render Driver",
])("소프트웨어 렌더러는 걸러낸다 — %s", (renderer) => {
  expect(isSoftwareGl(fakeGl(renderer))).toBe(true);
});

it.each(["Apple GPU", "ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Pro, Unspecified Version)", "Adreno (TM) 740", "Mali-G78"])(
  "GPU 는 그대로 쓴다 — %s",
  (renderer) => {
    expect(isSoftwareGl(fakeGl(renderer))).toBe(false);
  },
);

it("이름을 못 읽으면 GPU 로 본다", () => {
  expect(isSoftwareGl(fakeGl(null))).toBe(false);
});
