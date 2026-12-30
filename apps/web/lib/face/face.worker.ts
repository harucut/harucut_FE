import { createFaceEngine, type FaceEngine, type FaceEngineConfig, type FoundFaces } from "@/lib/face/faceEngine";

/* 얼굴 찾기 워커. 메인 스레드(미리보기·카운트다운)를 막지 않고 카메라 프레임마다 찾으려고 여기서 돌린다. */

export type FaceWorkerRequest =
  | { type: "init"; config: FaceEngineConfig }
  | { type: "track"; id: number; image: ImageBitmap; timeMs: number }
  | { type: "detect"; id: number; image: ImageBitmap };

export type FaceWorkerResponse =
  | { type: "ready" }
  | { type: "failed" }
  /** `faces` 가 null 이면 이번 그림은 못 봤다. */
  | { type: "faces"; id: number; faces: FoundFaces | null };

type WorkerScope = {
  importScripts: (...urls: string[]) => void;
  import?: (url: string) => Promise<unknown>;
  postMessage: (message: FaceWorkerResponse, transfer?: Transferable[]) => void;
  onmessage: ((event: MessageEvent<FaceWorkerRequest>) => void) | null;
};
const scope = globalThis as unknown as WorkerScope;

/** 번들러에 따라 클래식 워커(운영 빌드)일 수도 모듈 워커(개발 서버)일 수도 있다. 모듈 워커는 importScripts 가 늘 던진다. */
function isModuleWorker() {
  try {
    scope.importScripts();
    return false;
  } catch {
    return true;
  }
}

let engine: FaceEngine | null = null;

scope.onmessage = async ({ data }) => {
  if (data.type === "init") {
    try {
      const useModule = isModuleWorker();
      // MediaPipe 가 모듈 워커에서 wasm 로더를 받을 때 쓰는 자리. 번들러가 import 를 바꾸지 않게 표시한다.
      if (useModule) scope.import = (url) => import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url);
      engine = await createFaceEngine(data.config, useModule);
      scope.postMessage({ type: "ready" });
    } catch {
      scope.postMessage({ type: "failed" });
    }
    return;
  }
  let faces: FoundFaces | null = null;
  const { width, height } = data.image;
  try {
    if (engine) faces = data.type === "track" ? engine.track(data.image, width, height, data.timeMs) : engine.detect(data.image, width, height);
  } catch {
    faces = null;
  }
  data.image.close();
  scope.postMessage({ type: "faces", id: data.id, faces }, faces ? [faces.points.buffer] : []);
};
