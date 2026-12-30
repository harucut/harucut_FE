import {
  composeFrameImage,
  downloadBlob,
  downloadFromUrl,
} from "@/lib/canvas/composeFrame";
import { installFakeCanvas, recordingContext } from "@/tests/fakeCanvas";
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

/*
  아래는 2026-12-25 실행 흔적(jest 커버리지)에서 한 번도 지나가지 않은 갈래다. 전부 운영에서 닿는다 —
  기록 화면(app/history/page.tsx 의 handleDownload)과 완성 화면(app/create/result/page.tsx 의 handleDownloadImage).
*/
describe("브라우저에서 주소로 내려받기", () => {
  const previousFetch = global.fetch;
  const previousCreate = URL.createObjectURL;
  const previousRevoke = URL.revokeObjectURL;
  let clicks: Array<{ href: string; download: string; rel: string; attached: boolean }>;

  beforeEach(() => {
    clicks = [];
    jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicks.push({ href: this.href, download: this.download, rel: this.rel, attached: document.body.contains(this) });
    });
    URL.createObjectURL = jest.fn(() => "blob:download");
    URL.revokeObjectURL = jest.fn();
  });

  afterEach(() => {
    global.fetch = previousFetch;
    URL.createObjectURL = previousCreate;
    URL.revokeObjectURL = previousRevoke;
  });

  it.each<[string, () => Promise<unknown>]>([
    ["실패 응답(403 — 서명 만료)", () => Promise.resolve({ ok: false, status: 403 })],
    ["받아 오지 못함(교차 출처 읽기 거부)", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["본문을 읽다 끊김", () => Promise.resolve({ ok: true, blob: () => Promise.reject(new Error("network")) })],
  ])("%s 이면 던지지 않고 그 주소를 내려받기 링크로 누른다", async (_label, respond) => {
    global.fetch = jest.fn(respond) as unknown as typeof fetch;

    await expect(downloadFromUrl("https://cdn.example/result.jpg?sig=1", "우리 넷.jpg")).resolves.toBeUndefined();

    expect(global.fetch).toHaveBeenCalledWith("https://cdn.example/result.jpg?sig=1", { credentials: "omit", referrerPolicy: "no-referrer" });
    expect(clicks).toEqual([{ href: "https://cdn.example/result.jpg?sig=1", download: "우리 넷.jpg", rel: "noreferrer", attached: true }]);
    expect(document.querySelector("a")).toBeNull();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it.each([
    ["형식도 확장자도 알 수 없으면 넘겨받은 이름 그대로", "", "https://cdn.example/object/abc123", "우리 넷", "우리 넷"],
    ["형식이 없으면 주소의 확장자를 붙인다", "", "https://cdn.example/a/result.PNG?sig=1", "우리 넷", "우리 넷.png"],
    ["응답 형식이 주소의 확장자보다 먼저다", "image/webp", "https://cdn.example/a/result.png", "우리 넷.png", "우리 넷.webp"],
    ["jpeg 는 jpg 로 적는다", "", "https://cdn.example/a/result.jpeg", "우리 넷", "우리 넷.jpg"],
  ])("%s", async (_label, type, url, filename, expected) => {
    global.fetch = jest.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(["bytes"], { type }) });

    await downloadFromUrl(url, filename);

    expect(clicks).toEqual([{ href: "blob:download", download: expected, rel: "", attached: true }]);
  });

  it("받은 blob 의 임시 주소는 바로 지우지 않고 페이지를 떠날 때 지운다 — 사파리는 확인 뒤에 읽는다", async () => {
    // 앞선 시험들이 걸어 둔 정리를 먼저 비운다(같은 window 를 쓴다).
    window.dispatchEvent(new Event("pagehide"));
    (URL.revokeObjectURL as jest.Mock).mockClear();

    await downloadBlob(new Blob(["png"], { type: "image/png" }), "cut.png");

    expect(clicks).toEqual([{ href: "blob:download", download: "cut.png", rel: "", attached: true }]);
    expect(document.querySelector("a")).toBeNull();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();

    window.dispatchEvent(new Event("pagehide"));
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:download");

    // 한 번만 듣는다.
    window.dispatchEvent(new Event("pagehide"));
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
  });
});

describe("셸 안에서 저장이 되면", () => {
  const previousFetch = global.fetch;

  function installOkShell() {
    const types: string[] = [];
    window.__HARUCUT_NATIVE__ = { version: 1, platform: "android" };
    window.ReactNativeWebView = {
      postMessage: (raw: string) => {
        const message = JSON.parse(raw) as { type: string; id?: string; url?: string; filename?: string };
        types.push(message.type === "save-url" ? `save-url:${message.url}:${message.filename}` : message.type);
        if (message.type !== "save-url" && message.type !== "save-end") return;
        queueMicrotask(() => window.__harucutNativeResolve__?.(message.id!, { ok: true }));
      },
    };
    return types;
  }

  afterEach(() => {
    global.fetch = previousFetch;
    delete window.__HARUCUT_NATIVE__;
    delete window.ReactNativeWebView;
    delete window.__harucutNativeResolve__;
  });

  it("주소 저장은 주소·이름만 셸에 넘기고 웹은 받아 오지도 링크를 누르지도 않는다", async () => {
    const types = installOkShell();
    global.fetch = jest.fn() as unknown as typeof fetch;
    const click = jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    await expect(downloadFromUrl("https://cdn.example/result.jpg", "우리 넷.jpg")).resolves.toBeUndefined();

    expect(types).toEqual(["save-url:https://cdn.example/result.jpg:우리 넷.jpg"]);
    expect(global.fetch).not.toHaveBeenCalled();
    expect(click).not.toHaveBeenCalled();
  });

  it("blob 저장은 조각으로 넘기고 링크를 누르지 않는다", async () => {
    const types = installOkShell();
    const click = jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    await expect(downloadBlob(new Blob([new Uint8Array(8)], { type: "image/png" }), "cut.png")).resolves.toBeUndefined();

    expect(types[0]).toBe("save-begin");
    expect(types[types.length - 1]).toBe("save-end");
    expect(click).not.toHaveBeenCalled();
  });
});

describe("composeFrame — 이미지 배경", () => {
  const one = { totalWidth: 100, totalHeight: 200, slots: [{ x: 10, y: 10, width: 80, height: 80 }] };
  const loaders = jest.requireMock("@/lib/canvas/loaders") as { loadImage: jest.Mock };

  /** 그린 순서(`fill`·`draw:<src>`)와 그림마다 걸린 투명도를 읽는다. */
  function stubCanvasWithAlpha() {
    const { ctx, calls, sets } = recordingContext({ getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) });
    installFakeCanvas(ctx);
    return {
      order: () =>
        calls.flatMap(([name, ...args]) => {
          if (name === "fillRect") return [`fill:${args.join(",")}`];
          if (name === "drawImage") return [`draw:${(args[0] as { src?: string }).src}:${args.slice(1).join(",")}`];
          return [];
        }),
      alphas: () => sets.filter(([name]) => name === "globalAlpha").map(([, value]) => value),
    };
  }

  const theme = (background: ThemeExportJson["background"]): ThemeExportJson => ({ frameId: "classic-4", background, components: [] });

  it("테두리 색을 칠한 위, 사진 아래에 배경 그림을 화면 가득(cover) 깐다", async () => {
    const canvas = stubCanvasWithAlpha();

    await composeFrameImage({
      layout: one,
      borderColor: "#ffffff",
      sources: [{ src: "/photo.jpg" }],
      theme: theme({ type: "IMAGE", key: "bg-key", url: "/bg.png", opacity: 0.4 }),
    });

    // 배경 그림은 100×100 이라 100×200 판에 맞추면 200×200, 가운데 정렬로 x 가 -50 이다.
    expect(canvas.order()).toEqual(["fill:0,0,100,200", "draw:/bg.png:-50,0,200,200", "draw:/photo.jpg:10,10,80,80"]);
    expect(canvas.alphas()).toEqual([0.4]);
  });

  it.each([
    ["생략하면 불투명", undefined, 1],
    ["1 을 넘으면 1", 3, 1],
    ["음수면 0", -1, 0],
  ])("배경 투명도 — %s", async (_label, opacity, expected) => {
    const canvas = stubCanvasWithAlpha();

    await composeFrameImage({
      layout: one,
      borderColor: "#ffffff",
      sources: [{ src: "/photo.jpg" }],
      theme: theme({ type: "IMAGE", key: "bg-key", url: "/bg.png", ...(opacity === undefined ? {} : { opacity }) }),
    });

    expect(canvas.alphas()).toEqual([expected]);
  });

  it("배경 그림 주소가 없으면 받으러 가지 않고 색만 칠한다", async () => {
    const canvas = stubCanvasWithAlpha();
    loaders.loadImage.mockClear();

    await composeFrameImage({
      layout: one,
      borderColor: "#ffffff",
      sources: [{ src: "/photo.jpg" }],
      theme: theme({ type: "IMAGE", key: "bg-key" }),
    });

    expect(loaders.loadImage.mock.calls.map(([src]) => src)).toEqual(["/photo.jpg"]);
    expect(canvas.order()).toEqual(["fill:0,0,100,200", "draw:/photo.jpg:10,10,80,80"]);
  });

  it("배경 그림을 못 받아도 합성은 끝낸다 — 색 배경만 쓴다", async () => {
    const canvas = stubCanvasWithAlpha();
    const actual = loaders.loadImage.getMockImplementation()!;
    loaders.loadImage.mockImplementation(async (src: string) => {
      if (src === "/bg.png") throw new Error("404");
      return actual(src);
    });
    try {
      await expect(
        composeFrameImage({
          layout: one,
          borderColor: "#ffffff",
          sources: [{ src: "/photo.jpg" }],
          theme: theme({ type: "IMAGE", key: "bg-key", url: "/bg.png" }),
        }),
      ).resolves.toBeInstanceOf(Blob);
      expect(canvas.order()).toEqual(["fill:0,0,100,200", "draw:/photo.jpg:10,10,80,80"]);
      expect(canvas.alphas()).toEqual([]);
    } finally {
      loaders.loadImage.mockImplementation(actual);
    }
  });

  it("사진을 못 받으면 합성이 실패한다 — 빈 칸으로 내보내지 않는다", async () => {
    stubCanvasWithAlpha();
    const actual = loaders.loadImage.getMockImplementation()!;
    loaders.loadImage.mockImplementation(async () => { throw new Error("decode"); });
    try {
      await expect(
        composeFrameImage({ layout: one, borderColor: "#ffffff", sources: [{ src: "/photo.jpg" }] }),
      ).rejects.toThrow("decode");
    } finally {
      loaders.loadImage.mockImplementation(actual);
    }
  });

  it("2D 컨텍스트를 못 얻으면 사진을 받으러 가기 전에 끊는다", async () => {
    installFakeCanvas(null as unknown as CanvasRenderingContext2D);
    loaders.loadImage.mockClear();

    await expect(
      composeFrameImage({ layout: one, borderColor: "#ffffff", sources: [{ src: "/photo.jpg" }] }),
    ).rejects.toThrow("2d context not available");
    expect(loaders.loadImage).not.toHaveBeenCalled();
  });
});
