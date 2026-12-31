import { readFileSync } from "node:fs";
import { join } from "node:path";

// wasm 은 CDN 에서, 부르는 코드는 패키지에서 온다. 패키지만 올리면 둘의 판이 갈려 얼굴 보정이 조용히 멈춘다.
it("CDN 에서 받는 MediaPipe wasm 의 버전이 설치한 패키지와 같다", () => {
  const { dependencies } = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8"));
  const source = readFileSync(join(process.cwd(), "lib/face/faceClient.ts"), "utf8");

  expect(source).toContain(`/@mediapipe/tasks-vision@${dependencies["@mediapipe/tasks-vision"]}/wasm`);
});
