"use client";

import type { FaceWorkerRequest, FaceWorkerResponse } from "@/lib/face/face.worker";
import type { FoundFaces } from "@/lib/face/faceEngine";

/*
  얼굴 찾기를 부르는 쪽. 보통은 워커에서, 워커가 안 되는 브라우저(OffscreenCanvas WebGL 이 없는 iOS 16 등)에서는
  메인 스레드에서 돈다. 모델(3.76MB)과 wasm 은 처음 촬영 화면에서 받는다. 받기 전이나 못 받으면
  얼굴 보정 없이 찍는다 — 미리보기와 셔터가 같은 답(null)을 본다.
*/

/**
 * wasm 과 모델은 공개 CDN 에서 받는다. 버전은 `package.json` 의 `@mediapipe/tasks-vision` 과 같아야 한다.
 *
 * 자체 호스팅으로 넘기려면 `node_modules/@mediapipe/tasks-vision/wasm` 을 `public/mediapipe/wasm` 으로, 모델을
 * `public/mediapipe/face_landmarker.task` 로 복사하고 `NEXT_PUBLIC_MEDIAPIPE_WASM_BASE`·`NEXT_PUBLIC_FACE_LANDMARKER_URL`
 * 을 준다. CSP 를 붙이면 CDN 출처와 `wasm-unsafe-eval` 을 열어야 한다.
 */
const MEDIAPIPE_WASM_BASE =
  process.env.NEXT_PUBLIC_MEDIAPIPE_WASM_BASE?.trim() ||
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm";

const FACE_MODEL_URL =
  process.env.NEXT_PUBLIC_FACE_LANDMARKER_URL?.trim() ||
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

/** 모델에 주는 그림의 긴 변. 얼굴 하나를 256px 로 보므로, 멀리 있는 얼굴이 뭉개지지 않을 만큼이면 된다. */
const TRACK_MAX_SIDE = 960;
/** 사진은 한 번만 보므로 단체 사진의 작은 얼굴까지 넉넉히 본다. */
const DETECT_MAX_SIDE = 1600;
/** 셔터가 얼굴을 기다리는 상한. 넘으면 보정 없이 담는다 — 촬영이 멈추면 안 된다. */
const DETECT_TIMEOUT_MS = 2_000;
/** 메인 스레드에서는 찾는 동안 타이머도 화면도 멈춰 위 상한이 듣지 않는다. 조각을 더 볼지 이 시간으로 끊는다. */
const MAIN_THREAD_DETECT_BUDGET_MS = 500;

type Backend = {
  /** 메인 스레드에서 도는가. 그러면 미리보기가 간격을 두고 불러야 한다. */
  onMainThread: boolean;
  track: (video: HTMLVideoElement, timeMs: number) => Promise<FoundFaces | null>;
  detect: (photo: HTMLCanvasElement) => Promise<FoundFaces | null>;
};

let loading: Promise<Backend | null> | null = null;
let backend: Backend | null = null;

function shrink(source: ImageBitmapSource, width: number, height: number, maxSide: number) {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return createImageBitmap(source, {
    resizeWidth: Math.max(1, Math.round(width * scale)),
    resizeHeight: Math.max(1, Math.round(height * scale)),
    resizeQuality: "low",
  });
}

const config = { wasmBase: MEDIAPIPE_WASM_BASE, modelUrl: FACE_MODEL_URL };

async function startWorker(): Promise<Backend> {
  const worker = new Worker(new URL("./face.worker.ts", import.meta.url), { type: "module" });
  const waiting = new Map<number, (faces: FoundFaces | null) => void>();
  const send = (message: FaceWorkerRequest, transfer: Transferable[] = []) => worker.postMessage(message, transfer);

  await new Promise<void>((resolve, reject) => {
    worker.onerror = () => reject(new Error("face worker"));
    worker.onmessage = ({ data }: MessageEvent<FaceWorkerResponse>) => {
      if (data.type === "ready") resolve();
      else reject(new Error("face worker init"));
    };
    // 상대 주소(자체 호스팅 `/mediapipe/wasm`)는 워커 안에서 기준이 달라질 수 있어 여기서 절대 주소로 만든다.
    send({
      type: "init",
      config: {
        wasmBase: new URL(config.wasmBase, window.location.href).href,
        modelUrl: new URL(config.modelUrl, window.location.href).href,
      },
    });
  }).catch((cause) => {
    worker.terminate();
    throw cause;
  });

  const settle = (id: number, faces: FoundFaces | null) => {
    waiting.get(id)?.(faces);
    waiting.delete(id);
  };
  worker.onmessage = ({ data }: MessageEvent<FaceWorkerResponse>) => {
    if (data.type === "faces") settle(data.id, data.faces);
  };
  worker.onerror = () => [...waiting.keys()].forEach((id) => settle(id, null));

  let nextId = 0;
  const ask = (message: (id: number) => FaceWorkerRequest, image: ImageBitmap) =>
    new Promise<FoundFaces | null>((resolve) => {
      nextId += 1;
      waiting.set(nextId, resolve);
      send(message(nextId), [image]);
    });

  return {
    onMainThread: false,
    async track(video, timeMs) {
      const image = await shrink(video, video.videoWidth, video.videoHeight, TRACK_MAX_SIDE);
      return ask((id) => ({ type: "track", id, image, timeMs }), image);
    },
    async detect(photo) {
      const image = await shrink(photo, photo.width, photo.height, DETECT_MAX_SIDE);
      return ask((id) => ({ type: "detect", id, image }), image);
    },
  };
}

async function startOnMainThread(): Promise<Backend> {
  const { createFaceEngine } = await import("@/lib/face/faceEngine");
  const engine = await createFaceEngine(config);
  return {
    onMainThread: true,
    track: async (video, timeMs) => engine.track(video, video.videoWidth, video.videoHeight, timeMs),
    detect: async (photo) => engine.detect(photo, photo.width, photo.height, MAIN_THREAD_DETECT_BUDGET_MS),
  };
}

/** 모델을 받아 둔다. 실패하면 이 페이지에서는 얼굴 보정 없이 찍는다(새로고침하면 다시 시도). */
export function preloadFaces(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  loading ??= startWorker()
    .catch(startOnMainThread)
    .then((started) => (backend = started))
    .catch(() => null);
  return loading.then(Boolean);
}

/** 미리보기 영상의 지금 프레임에서 얼굴을 찾는다. 준비 전이거나 못 보면 null. */
export async function trackFaces(video: HTMLVideoElement): Promise<FoundFaces | null> {
  if (!backend) return null;
  return backend.track(video, performance.now()).catch(() => null);
}

/** 메인 스레드에서 찾고 있는가. 미리보기가 찾는 간격을 정할 때 본다. */
export function facesBlockMainThread() {
  return backend?.onMainThread ?? false;
}

/** 찍은 한 장에서 얼굴을 찾는다. 준비 전이거나 못 보면 null. */
export async function detectFaces(photo: HTMLCanvasElement): Promise<FoundFaces | null> {
  if (!backend) return null;
  let timer = 0;
  const timeout = new Promise<null>((resolve) => {
    timer = window.setTimeout(() => resolve(null), DETECT_TIMEOUT_MS);
  });
  return Promise.race([backend.detect(photo).catch(() => null), timeout]).finally(() => window.clearTimeout(timer));
}
