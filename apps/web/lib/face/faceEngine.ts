import { createFaceFollower, findFaces, MAX_FACES, type Face, type Look } from "@/lib/face/faceFinder";

/*
  얼굴의 점 478개를 찾는 모델(MediaPipe Face Landmarker, Apache-2.0). 워커(face.worker.ts)에서 돌고, 워커를 못 쓰는
  브라우저에서만 메인 스레드에서 돈다(faceClient.ts). 어디를 볼지는 faceFinder.ts 가 정하고 여기서는 보기만 한다.

  모델의 영상 모드는 쓰지 않는다 — 여러 명이면 프레임마다 다른 사람을 놓쳤다(2026-12-30 실측: 두 사람 영상 75프레임 중
  둘 다 찾은 것이 3프레임). 이어 보기는 faceFinder.ts 가 한다.
*/

/** 얼굴 하나의 점 수. */
export const FACE_POINTS = 478;

/** 찾은 얼굴들. `points` 는 x,y 를 이어 붙인 값(얼굴마다 478×2개)이고 좌표는 0..1(그림 폭·높이 기준)이다. */
export type FoundFaces = { ids: number[]; points: Float32Array };

type Frame = ImageBitmap | HTMLVideoElement | HTMLCanvasElement;
export type FaceEngine = {
  /** 영상의 한 프레임. 같은 사람은 부를 때마다 같은 번호다. */
  track: (image: Frame, width: number, height: number, timeMs: number) => FoundFaces;
  /** 사진 한 장. `budgetMs` 를 넘기면 남은 확대 조각은 보지 않는다. */
  detect: (image: Frame, width: number, height: number, budgetMs?: number) => FoundFaces;
};

export type FaceEngineConfig = { wasmBase: string; modelUrl: string };

/** 여러 자리를 모아 볼 때 한 칸의 크기. 모델이 얼굴을 256px 로 잘라 보므로 더 키워도 얻는 것이 없다. */
const CELL = 256;
/** 한 자리만 볼 때 긴 변의 상한. */
const SINGLE_MAX = 960;

function pack(faces: readonly { id: number; face: Face }[], width: number, height: number): FoundFaces {
  const points = new Float32Array(faces.length * FACE_POINTS * 2);
  faces.forEach(({ face }, faceIndex) => {
    const offset = faceIndex * FACE_POINTS * 2;
    for (let i = 0; i < FACE_POINTS; i += 1) {
      points[offset + i * 2] = face[i].x / width;
      points[offset + i * 2 + 1] = face[i].y / height;
    }
  });
  return { ids: faces.map(({ id }) => id), points };
}

function makeCanvas() {
  return typeof document === "undefined" ? new OffscreenCanvas(1, 1) : document.createElement("canvas");
}

/** `useModule`: 모듈 워커에서는 importScripts 를 못 써서 ES 모듈판 wasm 로더를 받는다. */
export async function createFaceEngine({ wasmBase, modelUrl }: FaceEngineConfig, useModule = false): Promise<FaceEngine> {
  const vision = await import("@mediapipe/tasks-vision");
  const [fileset, model] = await Promise.all([
    vision.FilesetResolver.forVisionTasks(wasmBase, useModule),
    fetch(modelUrl).then(async (response) => {
      if (!response.ok) throw new Error(`face model ${response.status}`);
      return new Uint8Array(await response.arrayBuffer());
    }),
  ]);
  const landmarker = await vision.FaceLandmarker.createFromOptions(fileset, {
    // GPU 는 누끼 모델에서 빈 결과를 줬고(lib/canvas/personCutout.ts), 2026-12-05 실습도 CPU 가 더 빨랐다(22ms vs 72ms).
    baseOptions: { modelAssetBuffer: model, delegate: "CPU" },
    // 라이브러리는 UA 로 OffscreenCanvas 를 쓸지 고르는데, iOS 크롬처럼 「Version/」 이 없는 UA 는 못 쓰는 것으로 보고
    // document 를 찾다가 워커에서 죽는다. 워커에서는 직접 준다.
    ...(typeof document === "undefined" ? { canvas: new OffscreenCanvas(1, 1) } : {}),
    runningMode: "IMAGE",
    // 모아 볼 때 옆 사람이 칸에 함께 들어와 자리를 차지한다.
    numFaces: MAX_FACES * 2,
    minFaceDetectionConfidence: 0.4,
    minFacePresenceConfidence: 0.4,
    outputFaceBlendshapes: false,
    outputFacialTransformationMatrixes: false,
  });

  const sheet = makeCanvas();
  const ctx = sheet.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!ctx) throw new Error("face canvas");

  const look: Look<Frame> = (image, regions) => {
    const columns = Math.ceil(Math.sqrt(regions.length));
    const rows = Math.ceil(regions.length / columns);
    // 칸마다 자리를 가득 채운다(자리의 비율은 지킨다). 자리가 하나면 그림을 그 자리 크기로 만든다.
    const cells = regions.map((region, index) => {
      const long = Math.max(region.width, region.height);
      const scale = (regions.length === 1 ? Math.min(SINGLE_MAX, Math.max(CELL, long)) : CELL) / long;
      return { region, scale, x: (index % columns) * CELL, y: Math.floor(index / columns) * CELL };
    });
    const [only] = cells;
    sheet.width = regions.length === 1 ? Math.round(only.region.width * only.scale) : columns * CELL;
    sheet.height = regions.length === 1 ? Math.round(only.region.height * only.scale) : rows * CELL;
    for (const { region, scale, x, y } of cells) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, region.width * scale, region.height * scale);
      ctx.clip();
      // 그림 밖으로 나간 자리는 비워 둔다. 원본 좌표로 자르면 브라우저마다 밖을 다르게 다뤄서, 통째로 옮겨 그리고 칸으로 자른다.
      ctx.setTransform(scale, 0, 0, scale, x - region.x * scale, y - region.y * scale);
      ctx.drawImage(image, 0, 0);
      ctx.restore();
    }
    const answers: Face[][] = regions.map(() => []);
    for (const landmarks of landmarker.detect(sheet).faceLandmarks) {
      if (landmarks.length < FACE_POINTS) continue;
      const nose = landmarks[1];
      const index =
        regions.length === 1
          ? 0
          : Math.floor((nose.y * sheet.height) / CELL) * columns + Math.floor((nose.x * sheet.width) / CELL);
      const cell = cells[index];
      if (!cell) continue;
      answers[index].push(
        landmarks.map((point) => ({
          x: (point.x * sheet.width - cell.x) / cell.scale + cell.region.x,
          y: (point.y * sheet.height - cell.y) / cell.scale + cell.region.y,
        })),
      );
    }
    return answers;
  };

  const follow = createFaceFollower(look);
  return {
    track: (image, width, height, timeMs) => pack(follow(image, width, height, timeMs), width, height),
    detect: (image, width, height, budgetMs) =>
      pack(findFaces(look, image, width, height, budgetMs).map((face, id) => ({ id, face })), width, height),
  };
}
