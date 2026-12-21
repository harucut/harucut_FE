import {
  composeFrameImage,
  downloadBlob,
  downloadFromUrl,
} from "@/lib/canvas/composeFrame";
import { installFakeCanvas, recordingContext } from "@/lib/canvas/fakeCanvas";
import {
  getNativeSaveErrorMessage,
  type BridgeFailureCode,
} from "@/lib/nativeBridge";
import type { ThemeExportJson } from "@/lib/types/themeEditor";

jest.mock("@/lib/canvas/loaders", () => ({
  loadImage: jest.fn(async (src: string) => ({
    src,
    naturalWidth: 100,
    naturalHeight: 100,
  })),
}));

/** 가짜 캔버스를 끼우고, 그린 그림(`draw:<src>`)과 픽셀 굽기(`bake:x,y,w,h`)가 일어난 순서를 읽는 함수를 돌려준다. */
function stubCanvas() {
  let scale = 1;
  const { ctx, calls } = recordingContext({
    scale: (by: number) => {
      scale *= by;
    },
    getTransform: () => ({ a: scale, b: 0, c: 0, d: scale, e: 0, f: 0 }),
    getImageData: () => ({ data: Uint8ClampedArray.of(255, 0, 0, 255) }),
  });
  installFakeCanvas(ctx);

  return () =>
    calls.flatMap(([name, ...args]) => {
      if (name === "drawImage") return [`draw:${(args[0] as { src?: string }).src}`];
      if (name === "getImageData") return [`bake:${args.join(",")}`];
      return [];
    });
}

afterEach(() => {
  jest.restoreAllMocks();
});

const layout = {
  totalWidth: 100,
  totalHeight: 100,
  slots: [
    { x: 0, y: 0, width: 50, height: 50 },
    { x: 50, y: 0, width: 50, height: 50 },
    { x: 0, y: 50, width: 50, height: 50 },
    { x: 50, y: 50, width: 50, height: 50 },
  ],
};

describe("composeFrame validations", () => {
  // 슬롯 개수와 소스 개수가 다르면 합성을 시작하면 안 됩니다.
  it("throws when PNG sources length does not match slot count", async () => {
    await expect(
      composeFrameImage({
        layout,
        borderColor: "#000",
        sources: [{ src: "/a.png" }],
      }),
    ).rejects.toThrow("sources length must match slot count");
  });
});

/*
  비회원 저장본은 브라우저가 그린 이 그림이 전부다. 보정은 미리보기와 같은 색 표로 그린 칸 픽셀에 굽는다(2026-12-03).
  예전에는 크롬은 `ctx.filter`, 아이폰은 픽셀 굽기로 갈렸다 — 아이폰은 `ctx.filter` 를 받기만 하고 무시했다.
*/
describe("composeFrame 보정 — 그린 칸 픽셀에 굽는다", () => {
  const sources = [
    { src: "/a.png" },
    { src: "/b.png" },
    { src: "/c.png" },
    { src: "/d.png" },
  ];
  const bakes = (ops: string[]) => ops.filter((op) => op.startsWith("bake:"));

  it("사진을 그린 칸마다 픽셀에 굽고, 스티커는 그 뒤에 얹어 물들지 않는다", async () => {
    const ops = stubCanvas();

    await composeFrameImage({
      layout,
      borderColor: "#000000",
      sources,
      outputFilter: "B&W",
      theme: {
        frameId: "grid-4",
        background: { type: "COLOR", value: "#000000" },
        components: [
          {
            id: "heart",
            type: "STICKER",
            source: "/stickers/heart.png",
            x: 40,
            y: 40,
            width: 20,
            height: 20,
            scale: 1,
            rotation: 0,
            zIndex: 1,
          },
        ],
      },
    });

    expect(ops()).toEqual([
      "draw:/a.png",
      "bake:0,0,50,50",
      "draw:/b.png",
      "bake:50,0,50,50",
      "draw:/c.png",
      "bake:0,50,50,50",
      "draw:/d.png",
      "bake:50,50,50,50",
      "draw:/stickers/heart.png",
    ]);
  });

  it("기본(NONE)은 픽셀을 읽지 않는다", async () => {
    const ops = stubCanvas();

    await composeFrameImage({ layout, borderColor: "#000000", sources, outputFilter: "NONE" });

    expect(bakes(ops())).toEqual([]);
  });

  // 변이 6000 을 넘는 레이아웃은 ctx.scale(0.5)로 줄여 그린다(canvasBudget). 레이아웃 좌표를
  // 그대로 읽으면 엉뚱한 칸을 굽고, 캔버스를 통째로 읽으면 칸마다 16MP 를 훑는다.
  it("예산 배율이 걸려도 장치 픽셀로 옮긴 그 칸만 읽는다", async () => {
    const ops = stubCanvas();

    await composeFrameImage({
      layout: {
        totalWidth: 12000,
        totalHeight: 100,
        slots: [0, 1, 2, 3].map((index) => ({
          x: index * 3000,
          y: 0,
          width: 3000,
          height: 100,
        })),
      },
      borderColor: "#000000",
      sources,
      outputFilter: "SOFT",
    });

    expect(bakes(ops())).toEqual([
      "bake:0,0,1500,50",
      "bake:1500,0,1500,50",
      "bake:3000,0,1500,50",
      "bake:4500,0,1500,50",
    ]);
  });
});

/*
  앱 셸 안에서 사진첩 저장이 실패했을 때.

  여기서 던지는 모양이 화면 문구를 정한다. 일반 `Error` 로 바꾸면
  getUserFacingApiErrorMessage() 가 message 를 **일부러** 버려서(lib/apiError.ts 의
  getServerMessage), 재시도로는 절대 풀리지 않는 권한 거절에도 `잠시 후 다시 시도해 주세요.`
  만 뜬다 — 사용자가 설정을 열어야 한다는 사실이 통째로 사라진다.

  네이티브 브리지는 목하지 않는다. 목은 셸(ReactNativeWebView)뿐이라 프로토콜이 실제로 돈다.
*/
describe("셸 안에서 저장이 실패하면", () => {
  /** 저장 요청에 정해진 답을 돌려주는 가짜 셸. */
  function installShell(result: {
    ok: boolean;
    reason?: string;
    code?: BridgeFailureCode;
  }) {
    window.__HARUCUT_NATIVE__ = { version: 1, platform: "android" };
    window.ReactNativeWebView = {
      postMessage: (raw: string) => {
        const message = JSON.parse(raw) as { type: string; id?: string };
        if (message.type !== "save-url" && message.type !== "save-end") return;
        queueMicrotask(() => window.__harucutNativeResolve__?.(message.id!, result));
      },
    };
  }

  afterEach(() => {
    delete window.__HARUCUT_NATIVE__;
    delete window.ReactNativeWebView;
    delete window.__harucutNativeResolve__;
  });

  it("권한 거절은 네이티브가 쓴 안내를 그대로 실어 던진다", async () => {
    installShell({
      ok: false,
      reason: "설정에서 사진 접근을 허용해 주세요.",
      code: "photo-permission-blocked",
    });

    const error = await downloadFromUrl("https://x/y.png", "cut.png").then(
      () => null,
      (thrown: unknown) => thrown,
    );

    expect(getNativeSaveErrorMessage(error)).toBe("설정에서 사진 접근을 허용해 주세요.");
  });

  it("비회원 blob 저장도 같은 모양으로 던진다", async () => {
    installShell({
      ok: false,
      reason: "사진첩 저장 권한이 필요해요.",
      code: "photo-permission-denied",
    });

    const error = await downloadBlob(
      new Blob([new Uint8Array(8)], { type: "image/png" }),
      "cut.png",
    ).then(
      () => null,
      (thrown: unknown) => thrown,
    );

    expect(getNativeSaveErrorMessage(error)).toBe("사진첩 저장 권한이 필요해요.");
  });

  it("code 없는 실패는 사유를 화면으로 넘기지 않는다 — 폴백이 맞다", async () => {
    installShell({ ok: false, reason: "MediaLibrary is not available on this device" });

    const error = await downloadFromUrl("https://x/y.png", "cut.png").then(
      () => null,
      (thrown: unknown) => thrown,
    );

    expect(error).toBeInstanceOf(Error);
    expect(getNativeSaveErrorMessage(error)).toBeNull();
  });
});

// `fitCanvasScale` 시험은 소유자를 따라 `canvasBudget.test.ts` 로 옮겼다. 예산은 이제
// 합성만의 것이 아니라 `imageDecode` 도 쓰는 공용 잎(`lib/canvas/canvasBudget.ts`)이다.

test("JPEG 품질을 인코더에 넘기고 원본 배열과 무관하게 zIndex 순서대로 그린다", async () => {
  const ops = stubCanvas();
  const component = { type: "STICKER" as const, x: 0, y: 0, width: 10, height: 10, scale: 1, rotation: 0, styleJson: {} };
  const theme: ThemeExportJson = { frameId: "classic-4", components: [
    { ...component, id: "top", source: "/top.png", zIndex: 9 },
    { ...component, id: "bottom", source: "/bottom.png", zIndex: 1 },
  ] };
  await composeFrameImage({
    layout: { totalWidth: 100, totalHeight: 100, slots: [{ x: 0, y: 0, width: 100, height: 100 }] },
    borderColor: "#ffffff", sources: [{ src: "/photo.jpg" }], theme, mimeType: "image/jpeg", quality: 0.92,
  });
  expect(HTMLCanvasElement.prototype.toBlob).toHaveBeenCalledWith(expect.any(Function), "image/jpeg", 0.92);
  expect(ops().filter((op) => op.startsWith("draw:"))).toEqual(["draw:/photo.jpg", "draw:/bottom.png", "draw:/top.png"]);
  expect(theme.components[0].id).toBe("top");
});


test("다운로드 파일명은 응답 MIME과 일치하고 JPEG를 PNG로 표기하지 않는다", async () => {
  const previousFetch = global.fetch;
  const previousCreate = URL.createObjectURL;
  const filenames: string[] = [];
  const click = jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    filenames.push(this.download);
  });
  global.fetch = jest.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(["jpeg"], { type: "image/jpeg" }) });
  URL.createObjectURL = jest.fn(() => "blob:download");
  try {
    await downloadFromUrl("https://example.com/result.png", "내 사진.jpg.png");
    expect(filenames).toEqual(["내 사진.jpg"]);
  } finally {
    click.mockRestore();
    global.fetch = previousFetch;
    URL.createObjectURL = previousCreate;
  }
});
