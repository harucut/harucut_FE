/**
 * 서버 합성 오케스트레이션이 계약대로 움직이는지 지킨다.
 *
 * 실측 근거(docs/backend-contract.md):
 *  - 원본은 `type: FOURCUT_SOURCE` 로 올린다
 *  - 필터는 **서버가 모른다** — 올리기 전에 픽셀에 구워야 한다
 *  - 누끼는 켠 칸을 **올리기 전에** 픽셀에 굽는다(계약의 소유자는 그 문서다)
 *  - `frameId` 는 내 프레임이거나 **시스템 프레임**이어야 한다
 *
 * 누끼 모델(MediaPipe wasm)은 jsdom 에서 못 돈다. 그래서 여기서 지키는 것은 **배선**이다 —
 * 켠 칸만 굽는가, 실패하면 원본으로 가는가, 순서가 유지되는가, key 는 4개인가.
 * 모델 자체는 `lib/canvas/personCutout.test.ts` 가 본다.
 */
import {
  composeFourcutOnServer,
  SOURCE_REUSE_MS,
  describeComposeFailure,
  resolveComposeFrame,
  SystemFrameMissingError,
} from "@/lib/fourcutCompose";
import { installFakeCanvas, recordingContext } from "@/tests/fakeCanvas";
import { ComposeFailedError, ComposeTimeoutError } from "@/lib/composeApi";
import { filterColor } from "@/lib/frameFilters";

const mockListAllFrames = jest.fn();
const mockGetFrame = jest.fn();
const mockLoadImage = jest.fn();
const mockUpload = jest.fn();
const mockRequestCompose = jest.fn();
const mockWaitForCompose = jest.fn();
const mockCutout = jest.fn();

jest.mock("@/lib/remoteFrameApi", () => ({
  listAllFrames: (...args: unknown[]) => mockListAllFrames(...args),
  getFrame: (...args: unknown[]) => mockGetFrame(...args),
}));

jest.mock("@/lib/presignedUploadApi", () => ({
  PRESIGNED_UPLOAD_TYPES: { FOURCUT_SOURCE: "FOURCUT_SOURCE" },
  uploadToS3WithPresigned: (...args: unknown[]) => mockUpload(...args),
}));

jest.mock("@/lib/composeApi", () => ({
  // 에러 클래스는 진짜를 쓴다 — `instanceof` 로 분기하는 쪽을 가짜로 두면
  // 분기가 항상 빗나간다.
  ...jest.requireActual("@/lib/composeApi"),
  requestCompose: (...args: unknown[]) => mockRequestCompose(...args),
  waitForCompose: (...args: unknown[]) => mockWaitForCompose(...args),
  newIdempotencyKey: () => "web-fixed-key",
}));

jest.mock("@/lib/canvas/loaders", () => ({
  loadImage: (...args: unknown[]) => mockLoadImage(...args),
}));

// 모델은 못 돌리므로 계약만 흉내낸다: 성공하면 Blob, 실패하면 `reason` 을 단 에러.
jest.mock("@/lib/canvas/personCutout", () => ({
  cutoutPersonOnBlack: (...args: unknown[]) => mockCutout(...args),
  isPersonCutoutUnavailable: (error: unknown) =>
    error instanceof Error && "reason" in error,
}));

/** `personCutout` 이 던지는 "원본으로 돌아가라" 에러. */
class FakeCutoutError extends Error {
  constructor(readonly reason: string) {
    super("누끼를 만들지 못했어요.");
    this.name = "PersonCutoutUnavailableError";
  }
}

const layout = {
  totalWidth: 2000,
  totalHeight: 6000,
  slots: [
    { x: 150, y: 200, width: 1700, height: 1200 },
    { x: 150, y: 1480, width: 1700, height: 1200 },
    { x: 150, y: 2760, width: 1700, height: 1200 },
    { x: 150, y: 4040, width: 1700, height: 1200 },
  ],
};

const SOURCES = ["a", "b", "c", "d"];

/** 기본 프레임(classic-4)에 고른 4장으로 서버 합성을 건다. 시험이 보려는 인자만 바꿔 넘긴다. */
function compose(over: Partial<Parameters<typeof composeFourcutOnServer>[0]> = {}) {
  return composeFourcutOnServer({
    sources: SOURCES,
    layout,
    outputFilter: "NONE",
    frameId: "classic-4",
    remoteFrameId: null,
    ...over,
  });
}

/** 굽기에 실제로 넘어간 주소. 원본이면 원본 문자열, 누끼면 blob URL 이 보인다. */
function bakedSources() {
  return mockLoadImage.mock.calls.map(([src]) => src as string);
}

/** 세그멘테이션이 동시에 몇 개까지 겹쳤나. 순차면 1 이다. */
let peakCutoutConcurrency = 0;
let revokedUrls: string[] = [];

/** 어느 원본에서 나온 blob 인지. objectURL 주소에 그대로 적어 굽기까지 따라간다. */
let cutoutOf: WeakMap<Blob, string>;

/** 굽기 캔버스의 2D 컨텍스트에서 시험이 들여다보는 것. 칸마다 하나씩 생긴다. */
type BakeContext = {
  drawImage: jest.Mock;
  getImageData: jest.Mock;
  putImageData: jest.Mock;
};
let bakeContexts: BakeContext[];

function cutoutResultFor(src: string) {
  const blob = new Blob(["cutout"], { type: "image/jpeg" });
  cutoutOf.set(blob, src);
  return { blob, width: 1700, height: 1200, personPixels: 1234 };
}

afterEach(() => {
  jest.restoreAllMocks();
});

beforeEach(() => {
  jest.clearAllMocks();

  // jsdom 캔버스는 2D 컨텍스트도 toBlob 도 없다. 굽는 단계는 형식만 확인하면 되므로 최소로 흉내낸다.
  bakeContexts = [];
  installFakeCanvas(
    () => {
      const watched: BakeContext = {
        drawImage: jest.fn(),
        // 아래는 보정을 픽셀에 굽는 데 쓴다. 칸을 빨간 점 하나로 흉내낸다.
        getImageData: jest.fn(() => ({ data: Uint8ClampedArray.of(255, 0, 0, 255) })),
        putImageData: jest.fn(),
      };
      bakeContexts.push(watched);
      return recordingContext({
        ...watched,
        getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
      }).ctx;
    },
    () => new Blob(["x"], { type: "image/jpeg" }),
  );

  // jsdom 에는 objectURL 이 없다. 어느 원본에서 나온 blob 인지 주소에 적어 두면
  // "누끼가 구워진 픽셀이 굽기로 넘어갔는가"를 그대로 읽을 수 있다.
  cutoutOf = new WeakMap<Blob, string>();
  revokedUrls = [];
  URL.createObjectURL = jest.fn(
    (blob: Blob) => `blob:cutout-of-${cutoutOf.get(blob) ?? "unknown"}`,
  ) as unknown as typeof URL.createObjectURL;
  URL.revokeObjectURL = jest.fn((url: string) => {
    revokedUrls.push(url);
  }) as unknown as typeof URL.revokeObjectURL;

  peakCutoutConcurrency = 0;
  let running = 0;
  mockCutout.mockImplementation(async (src: string) => {
    running += 1;
    peakCutoutConcurrency = Math.max(peakCutoutConcurrency, running);
    // 실제 세그멘테이션은 장당 450ms 다. 동시에 걸리면 여기서 겹친다.
    await new Promise((resolve) => setTimeout(resolve, 0));
    running -= 1;

    return cutoutResultFor(src);
  });

  mockGetFrame.mockResolvedValue({
    frameId: 99,
    frameType: "CLASSIC",
    components: [],
  });
  mockLoadImage.mockResolvedValue({ naturalWidth: 600, naturalHeight: 800 });
  mockUpload.mockImplementation(async ({ file }: { file: File }) => ({
    key: `uploads/users/me/fourcuts/sources/${file.name}`,
  }));
  mockRequestCompose.mockResolvedValue({ jobId: 7, status: "PENDING" });
  mockWaitForCompose.mockResolvedValue({ jobId: 7, status: "DONE", mediaId: 42 });
});

describe("resolveComposeFrame", () => {
  it("먼저 등록된 장식 자산을 합성 기준 프레임으로 고르지 않는다", async () => {
    mockListAllFrames.mockResolvedValue([
      { frameId: 2, frameType: "CLASSIC", isSystem: true, title: "[스티커] 웨딩/하트" },
      { frameId: 6, frameType: "CLASSIC", isSystem: true, title: "기본 클래식" },
    ]);
    await expect(resolveComposeFrame("classic-4", null)).resolves.toMatchObject({ frameId: 6 });
  });
  it("내가 만든 프레임을 골랐으면 그 id 를 그대로 쓴다", async () => {
    await expect(resolveComposeFrame("classic-4", 99)).resolves.toEqual({
      frameId: 99,
      cellCutouts: [false, false, false, false],
    });
    expect(mockListAllFrames).not.toHaveBeenCalled();
  });

  // 누끼 토글은 프레임에만 있다. 세션은 id 만 들고 다니므로 여기서 읽어 굽기로 넘긴다.
  it("꾸민 프레임의 누끼 토글을 같이 돌려준다", async () => {
    mockGetFrame.mockResolvedValue({
      frameId: 99,
      frameType: "CLASSIC",
      cellCutouts: [true, false, true, false],
      components: [],
    });

    await expect(resolveComposeFrame("classic-4", 99)).resolves.toEqual({
      frameId: 99,
      cellCutouts: [true, false, true, false],
    });
    expect(mockGetFrame).toHaveBeenCalledWith(99);
  });

  // 생략 규칙: 안 왔거나 4개가 아니면 전부 꺼진 것이다(구 프레임). 근거는 소유 문서.
  it("누끼가 4개가 아니면 전부 꺼진 것으로 본다", async () => {
    mockGetFrame.mockResolvedValue({
      frameId: 99,
      frameType: "CLASSIC",
      cellCutouts: [true, true],
      components: [],
    });

    await expect(resolveComposeFrame("classic-4", 99)).resolves.toEqual({
      frameId: 99,
      cellCutouts: [false, false, false, false],
    });
  });

  // 조회 한 번이 흔들렸다고 지금까지 되던 저장을 죽이지 않는다. 누끼만 포기한다.
  it("프레임 조회가 실패해도 id 는 살리고 누끼만 끈다", async () => {
    mockGetFrame.mockRejectedValue(new Error("network down"));
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});

    await expect(resolveComposeFrame("classic-4", 99)).resolves.toEqual({
      frameId: 99,
      cellCutouts: [false, false, false, false],
    });
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("누끼 없이 간다"),
      expect.any(Error),
    );

    warn.mockRestore();
  });

  // 시스템 프레임 id 는 환경마다 다르다. 하드코딩하지 않고 frameType 으로 찾는다.
  it("기본 프레임은 같은 frameType 의 시스템 프레임을 찾는다", async () => {
    mockListAllFrames.mockResolvedValue([
      { frameId: 3, frameType: "CLASSIC", isSystem: false },
      { frameId: 8, frameType: "WIDE", isSystem: true },
      { frameId: 6, frameType: "CLASSIC", isSystem: true },
    ]);

    await expect(resolveComposeFrame("classic-4", null)).resolves.toMatchObject({
      frameId: 6,
    });
    await expect(resolveComposeFrame("wide-4", null)).resolves.toMatchObject({
      frameId: 8,
    });
    // 목록에 이미 들어 있는 값이라 프레임을 한 번 더 묻지 않는다.
    expect(mockGetFrame).not.toHaveBeenCalled();
  });

  it("시스템 프레임의 누끼 토글도 목록에서 그대로 읽는다", async () => {
    mockListAllFrames.mockResolvedValue([
      {
        frameId: 6,
        frameType: "CLASSIC",
        isSystem: true,
        cellCutouts: [false, true, false, true],
      },
    ]);

    await expect(resolveComposeFrame("classic-4", null)).resolves.toEqual({
      frameId: 6,
      cellCutouts: [false, true, false, true],
    });
  });

  // 서버는 목록을 최신순으로 준다. 첫 번째를 집으면 시스템 프레임이 하나 늘어나는 순간
  // 기존 사용자의 결과물이 조용히 다른 프레임으로 바뀐다.
  it("같은 종류가 여럿이면 먼저 등록된 것을 고른다", async () => {
    mockListAllFrames.mockResolvedValue([
      { frameId: 17, frameType: "CLASSIC", isSystem: true },
      { frameId: 6, frameType: "CLASSIC", isSystem: true },
    ]);

    await expect(resolveComposeFrame("classic-4", null)).resolves.toMatchObject({
      frameId: 6,
    });
  });

  it("시스템 프레임이 없으면 분명한 오류를 낸다", async () => {
    mockListAllFrames.mockResolvedValue([]);

    await expect(resolveComposeFrame("grid-4", null)).rejects.toBeInstanceOf(
      SystemFrameMissingError,
    );
  });
});

describe("composeFourcutOnServer", () => {
  it.each(["poll", "replay"])("완료 응답의 주소와 이름을 전달한다 (%s)", async (path) => {
    const completed = { jobId: 7, status: "DONE", mediaId: 42, viewUrl: "https://storage/result.jpg", displayName: "사진.jpg" };
    if (path === "replay") mockRequestCompose.mockResolvedValueOnce(completed);
    else mockWaitForCompose.mockResolvedValueOnce(completed);

    const result = await compose({ remoteFrameId: 99 });
    expect(result).toEqual({ mediaId: 42, viewUrl: completed.viewUrl, displayName: completed.displayName });
    expect(mockWaitForCompose).toHaveBeenCalledTimes(path === "replay" ? 0 : 1);
  });

  it("원본 4장을 FOURCUT_SOURCE 로 올리고 그 key 로 합성을 건다", async () => {
    mockListAllFrames.mockResolvedValue([
      { frameId: 6, frameType: "CLASSIC", isSystem: true },
    ]);

    const result = await compose({ outputFilter: "B&W" });

    expect(result).toEqual({ mediaId: 42 });
    expect(mockUpload).toHaveBeenCalledTimes(4);

    for (const [args] of mockUpload.mock.calls) {
      expect(args.type).toBe("FOURCUT_SOURCE");
      // 원본은 사진이라 JPEG 으로 굽는다(PNG 면 10MB 제한에 걸린다).
      expect(args.file.type).toBe("image/jpeg");
    }

    expect(mockRequestCompose).toHaveBeenCalledWith({
      frameId: 6,
      sourceKeys: [
        "uploads/users/me/fourcuts/sources/source-1.jpg",
        "uploads/users/me/fourcuts/sources/source-2.jpg",
        "uploads/users/me/fourcuts/sources/source-3.jpg",
        "uploads/users/me/fourcuts/sources/source-4.jpg",
      ],
      idempotencyKey: "web-fixed-key",
    });
  });

  it("누끼가 다 꺼져 있으면 모델을 부르지 않는다", async () => {
    mockListAllFrames.mockResolvedValue([
      { frameId: 6, frameType: "CLASSIC", isSystem: true },
    ]);

    await compose();

    expect(mockCutout).not.toHaveBeenCalled();
    expect(bakedSources()).toEqual(SOURCES);
  });
});

/**
 * 서버는 보정을 모른다 — 올리는 원본에 이미 입혀져 있어야 한다. 미리보기와 같은 색 표로 굽는다(2026-12-03).
 * 예전 아이폰(WebKit)은 `ctx.filter` 를 받기만 하고 무시해서, 미리보기에는 흑백이 보였는데 저장본은 컬러였다.
 */
describe("composeFourcutOnServer — 필터를 원본 픽셀에 굽는다", () => {
  beforeEach(() => {
    mockListAllFrames.mockResolvedValue([
      { frameId: 6, frameType: "CLASSIC", isSystem: true },
    ]);
  });

  it("그린 칸을 픽셀로 구워 올린다", async () => {
    await compose({ outputFilter: "B&W" });

    expect(bakeContexts).toHaveLength(4);
    for (const ctx of bakeContexts) {
      // 굽기 캔버스가 곧 슬롯이라 칸 전체를 읽는다. 사진을 그린 **뒤에** 읽어야 한다.
      expect(ctx.getImageData).toHaveBeenCalledWith(0, 0, 1700, 1200);
      expect(ctx.drawImage.mock.invocationCallOrder[0]).toBeLessThan(
        ctx.getImageData.mock.invocationCallOrder[0],
      );
      // 빨강이 흑백 회색으로 바뀌어 같은 자리에 돌아간다.
      expect(ctx.putImageData).toHaveBeenCalledWith(
        { data: Uint8ClampedArray.of(...filterColor("B&W", [255, 0, 0]), 255) },
        0,
        0,
      );
    }
    expect(mockUpload).toHaveBeenCalledTimes(4);
  });
});

/**
 * `docs/backend-contract.md` 가 정한 대로, 켠 칸의 픽셀은 올리기 전에 여기서 바뀌어 있어야
 * 한다. 계약 자체는 그 문서가 갖는다 — 여기는 그 결과가 배선에 나타나는지만 본다.
 */
describe("composeFourcutOnServer — 누끼를 원본 픽셀에 굽는다", () => {
  beforeEach(() => {
    mockGetFrame.mockResolvedValue({
      frameId: 99,
      frameType: "CLASSIC",
      cellCutouts: [true, false, true, false],
      components: [],
    });
  });

  it("켠 칸만 누끼를 굽고 끈 칸은 원본 그대로 간다", async () => {
    await compose({ remoteFrameId: 99 });

    // 모델은 켠 칸에만, 원본 그대로 들어간다(자르기·필터 전이라 손대지 않은 사진이다).
    expect(mockCutout).toHaveBeenCalledTimes(2);
    expect(mockCutout.mock.calls.map(([src]) => src)).toEqual(["a", "c"]);

    // 켠 칸의 굽기에는 원본이 아니라 누끼 결과가 넘어간다. 순서는 슬롯 순서 그대로다.
    expect(bakedSources()).toEqual([
      "blob:cutout-of-a",
      "b",
      "blob:cutout-of-c",
      "d",
    ]);
  });

  // 실측 450ms/장. `delegate:'CPU'` 라 wasm 이 메인 스레드에서 동기로 돌아 같이 걸어도
  // 빨라지지 않고, 1700×1700 RGBA 11.6MB 버퍼만 네 벌 동시에 산다.
  it("모델은 한 장씩 돈다", async () => {
    await compose({ remoteFrameId: 99 });

    expect(peakCutoutConcurrency).toBe(1);
  });

  it("누끼를 켜도 올라가는 key 는 슬롯 순서로 정확히 4개다", async () => {
    await compose({ remoteFrameId: 99 });

    expect(mockUpload).toHaveBeenCalledTimes(4);
    expect(mockRequestCompose).toHaveBeenCalledWith({
      frameId: 99,
      sourceKeys: [
        "uploads/users/me/fourcuts/sources/source-1.jpg",
        "uploads/users/me/fourcuts/sources/source-2.jpg",
        "uploads/users/me/fourcuts/sources/source-3.jpg",
        "uploads/users/me/fourcuts/sources/source-4.jpg",
      ],
      idempotencyKey: "web-fixed-key",
    });
  });

  // 누끼 하나 때문에 촬영 전체를 잃지 않는다.
  it("한 칸의 누끼가 실패하면 그 칸만 원본으로 올린다", async () => {
    mockCutout.mockImplementation(async (src: string) => {
      if (src === "a") throw new FakeCutoutError("model-load");
      return cutoutResultFor(src);
    });

    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});

    const result = await compose({ remoteFrameId: 99 });

    // 촬영은 그대로 끝난다.
    expect(result).toEqual({ mediaId: 42 });
    expect(mockUpload).toHaveBeenCalledTimes(4);
    expect(bakedSources()).toEqual(["a", "b", "blob:cutout-of-c", "d"]);

    // 조용히 넘어가지 않는다 — 왜 안 됐는지 개발 로그에 사유가 남는다.
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("model-load"));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("1번째"));

    warn.mockRestore();
  });

  it("모델이 통째로 죽어도 네 장 다 원본으로 올라간다", async () => {
    mockCutout.mockRejectedValue(new FakeCutoutError("model-load"));
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});

    await expect(
      compose({ remoteFrameId: 99 }),
    ).resolves.toEqual({ mediaId: 42 });

    expect(bakedSources()).toEqual(SOURCES);
    expect(mockUpload).toHaveBeenCalledTimes(4);

    warn.mockRestore();
  });

  // 누끼는 **굽기 쪽**이다. 올리는 중간에 뜨면 한 장이 어긋나는 순간 절반만 올라간다.
  it("굽는 중에 한 장이 실패하면 누끼를 켰어도 한 장도 올리지 않는다", async () => {
    mockLoadImage.mockImplementation(async (src: string) => {
      if (src === "b") throw new Error("이미지를 읽지 못했다");
      return { naturalWidth: 600, naturalHeight: 800 };
    });

    await expect(
      compose({ remoteFrameId: 99 }),
    ).rejects.toThrow("이미지를 읽지 못했다");

    expect(mockUpload).not.toHaveBeenCalled();
    expect(mockRequestCompose).not.toHaveBeenCalled();
  });

  // blob 은 탭이 닫힐 때까지 산다. 실패해도 돌려준다.
  it("중간 blob 은 다 쓰고 되돌려 준다", async () => {
    await compose({ remoteFrameId: 99 });

    expect(revokedUrls.sort()).toEqual([
      "blob:cutout-of-a",
      "blob:cutout-of-c",
    ]);
  });
});

describe("composeFourcutOnServer — 올리기", () => {
  // 원본은 합성이 성공해야 서버가 지운다. 그래서 "합성에 못 쓸 원본"을 S3 에 올리는 순간
  // 그건 지울 수단이 없는 고아 객체가 된다 — 프론트에 파일 삭제 엔드포인트가 없다.
  // 아래 둘은 그 고아를 만드는 두 경로를 막아 둔다.
  it("굽는 중에 한 장이 실패하면 원본을 한 장도 올리지 않는다", async () => {
    mockListAllFrames.mockResolvedValue([
      { frameId: 6, frameType: "CLASSIC", isSystem: true },
    ]);

    // 세 번째 사진만 못 읽는다. 슬롯마다 "굽기 → 올리기"를 이어 붙이면 나머지 세 장은
    // 이미 S3 로 나간 뒤라, 쓰이지도 않을 원본이 사용자 버킷에 그대로 남았다.
    mockLoadImage.mockImplementation(async (src: string) => {
      if (src === "c") throw new Error("이미지를 읽지 못했다");
      return { naturalWidth: 600, naturalHeight: 800 };
    });

    await expect(
      compose(),
    ).rejects.toThrow("이미지를 읽지 못했다");

    expect(mockUpload).not.toHaveBeenCalled();
    expect(mockRequestCompose).not.toHaveBeenCalled();
  });

  it("한 장이 실패해도 나머지 업로드가 끝난 뒤에 알리고 남은 key 를 흘리지 않는다", async () => {
    mockListAllFrames.mockResolvedValue([
      { frameId: 6, frameType: "CLASSIC", isSystem: true },
    ]);

    const uploadError = new Error("S3 upload failed: 500");
    const finished: string[] = [];
    let releaseRest = () => {};
    const rest = new Promise<void>((resolve) => {
      releaseRest = resolve;
    });

    mockUpload.mockImplementation(async ({ file }: { file: File }) => {
      if (file.name === "source-1.jpg") throw uploadError;
      await rest;
      finished.push(file.name);
      return { key: `uploads/users/me/fourcuts/sources/${file.name}` };
    });

    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});

    const settled: string[] = [];
    const pending = compose().catch((error: unknown) => {
      settled.push("rejected");
      return error;
    });

    // 남은 세 장이 아직 올라가는 중이다. 여기서 먼저 빠져나가면 그 key 를 영영 모르고,
    // 사용자가 곧바로 재시도하면 끝나지 않은 업로드 위에 4장이 또 겹친다.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(settled).toEqual([]);

    releaseRest();

    // 오류는 감싸지 않고 그대로 올린다 — describeComposeFailure 가 에러 코드로 분기한다.
    await expect(pending).resolves.toBe(uploadError);
    expect(finished).toHaveLength(3);

    // key 가 모자라니 합성은 접수하지 않는다.
    expect(mockRequestCompose).not.toHaveBeenCalled();

    // 지울 수단이 없으니 남은 key 는 로그로라도 남긴다(삭제 API 가 열리면 여기서 부른다).
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("source-2.jpg"));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("source-4.jpg"));

    warn.mockRestore();
  });

  it("슬롯 수와 원본 수가 다르면 올리기 전에 막는다", async () => {
    await expect(
      compose({ sources: ["a", "b"] }),
    ).rejects.toThrow(/slot count/);

    expect(mockUpload).not.toHaveBeenCalled();
    expect(mockCutout).not.toHaveBeenCalled();
  });
});

/**
 * 「다시 준비하기」는 **같은 멱등키로** 다시 온다(app/create/result/page.tsx).
 *
 * 멱등키가 덮는 것은 합성 접수부터라, 그 앞의 원본 4장은 재시도마다 새 S3 키로 또 올라갔다.
 * 서버는 기존 작업을 재생하며 그 key 를 쳐다보지도 않으니 4장은 그대로 고아가 된다 —
 * 지울 엔드포인트가 없고, 로컬 개발에서도 버킷은 진짜 AWS 다.
 */
describe("composeFourcutOnServer — 같은 멱등키면 원본을 다시 올리지 않는다", () => {
  // 올려 둔 원본은 모듈 전역에 **한 벌** 남는다. 케이스마다 다른 멱등키를 써서 실행 순서에
  // 기대지 않는다 — 키를 돌려 쓰면 앞 케이스가 남긴 것이 뒤 케이스의 답을 바꾼다.
  const composeWith = (idempotencyKey: string) =>
    compose({ idempotencyKey });

  beforeEach(() => {
    mockListAllFrames.mockResolvedValue([
      { frameId: 6, frameType: "CLASSIC", isSystem: true },
    ]);
  });

  it("재시도는 이미 올려 둔 key 로 접수만 다시 간다", async () => {
    await composeWith("retry-same");
    expect(mockUpload).toHaveBeenCalledTimes(4);

    await composeWith("retry-same");

    // 두 번째 실행은 굽지도(loadImage) 올리지도(upload) 않는다.
    expect(mockLoadImage).toHaveBeenCalledTimes(4);
    expect(mockUpload).toHaveBeenCalledTimes(4);

    // 접수는 다시 간다 — 실패한 것이 그 뒤 단계일 수 있다(폴링 시간 초과 등).
    expect(mockRequestCompose).toHaveBeenCalledTimes(2);
    const [first, second] = mockRequestCompose.mock.calls.map(([body]) => body);
    expect(second.sourceKeys).toEqual(first.sourceKeys);
  });

  // 프레임·테마·레이아웃·필터·색·원본 중 하나라도 바뀌면 `ensureComposeIdempotencyKey` 가
  // 새 키를 만든다(lib/shootSessionStore.ts). 그건 재시도가 아니라 새 그림이라 다시 올린다.
  it("멱등키가 새로 잡히면 원본을 다시 올려 새로 합성한다", async () => {
    await composeWith("input-changed-before");
    await composeWith("input-changed-after");

    expect(mockUpload).toHaveBeenCalledTimes(8);
    expect(mockRequestCompose).toHaveBeenLastCalledWith(
      expect.objectContaining({ idempotencyKey: "input-changed-after" }),
    );
  });

  // 서버는 원본을 24시간 뒤에 지운다. 그 뒤에 같은 key 로 접수하면 SOURCE_MISSING 이다.
  it("23시간이 지난 원본은 다시 쓰지 않고 새로 올린다", async () => {
    const now = jest.spyOn(Date, "now").mockReturnValue(1_000_000);
    await composeWith("retry-after-a-day");
    expect(mockUpload).toHaveBeenCalledTimes(4);

    now.mockReturnValue(1_000_000 + SOURCE_REUSE_MS - 1);
    await composeWith("retry-after-a-day");
    expect(mockUpload).toHaveBeenCalledTimes(4);

    now.mockReturnValue(1_000_000 + SOURCE_REUSE_MS);
    await composeWith("retry-after-a-day");
    expect(mockUpload).toHaveBeenCalledTimes(8);
    now.mockRestore();
  });

  // 절반만 올라간 key 를 기억하면, 다음 재시도가 모자란 원본으로 합성을 접수한다.
  it("올리다 실패한 원본은 기억하지 않는다", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    mockUpload.mockRejectedValueOnce(new Error("S3 upload failed: 500"));

    await expect(composeWith("retry-after-failure")).rejects.toThrow(
      "S3 upload failed: 500",
    );
    expect(mockUpload).toHaveBeenCalledTimes(4);

    await expect(composeWith("retry-after-failure")).resolves.toEqual({
      mediaId: 42,
    });
    expect(mockUpload).toHaveBeenCalledTimes(8);

    warn.mockRestore();
  });
});

/**
 * 서버 합성 실패 사유를 화면에 올리지 않는다.
 *
 * `failureReason` 은 합성 Lambda 의 실패 페이로드를 옮긴 값이다
 * (스웨거: "사용자에게 그대로 보여줄 문구는 아니다"). 한국어가 섞여 있어도
 * 앞에 예외 클래스명이 붙으므로 언어를 따지지 않고 전부 버린다.
 */
describe("describeComposeFailure", () => {
  // 다시 해서 풀리는 실패의 기본 문구(2026-11-15). 다시 시도는 새 작업이라 newJobOnRetry 다.
  const RETRY = { message: "네컷을 만들지 못했어요. 다시 시도해 주세요.", retryable: true, newJobOnRetry: true };

  it.each([
    ["S3 원문", "NoSuchKeyException: The specified key does not exist. (Service: S3, Status Code: 404)"],
    ["재시도 소진", "RetriesExhausted"],
    ["한국어가 섞인 예외", "java.lang.IllegalArgumentException: 원본 사진 수가 슬롯 수와 다르다"],
    ["사유 없음", null],
  ])("%s 은 화면에 올리지 않고 우리 문구로 때운다", (_label, reason) => {
    const error = jest.spyOn(console, "error").mockImplementation(() => {});

    expect(describeComposeFailure(new ComposeFailedError(reason))).toEqual(RETRY);

    error.mockRestore();
  });

  // 문구가 따로 있는 실패 코드(app-shell §8). 프레임 파일 문제만 다른 프레임으로 — 같은 프레임으로는 몇 번을 해도 같다.
  // 다시 시도할 수 있는 서버 확정 실패(TIMED_OUT)는 새 작업으로 다시 보낸다(newJobOnRetry).
  it.each([
    ["ASSET_MISSING", "프레임을 불러오지 못했어요. 다른 프레임으로 시도해 주세요.", false],
    ["ASSET_UNREADABLE", "프레임을 불러오지 못했어요. 다른 프레임으로 시도해 주세요.", false],
    ["TIMED_OUT", "사진을 만드는 데 시간이 너무 걸렸어요. 다시 시도해 주세요.", true],
  ])("실패 코드 %s 이면 그에 맞는 문구를 쓴다", (code, message, retryable) => {
    const error = jest.spyOn(console, "error").mockImplementation(() => {});
    expect(describeComposeFailure(new ComposeFailedError("x", code))).toEqual({ message, retryable, newJobOnRetry: retryable });
    error.mockRestore();
  });

  // 자유 사진 칸 프레임은 합성 렌더가 열리기 전까지 409 FRAME-008 — 다시 눌러도 같으니 다른 프레임으로.
  it("자유 칸 프레임이 아직 막혀 있으면(FRAME-008) 재시도 대신 그 문구를 보인다", () => {
    const error = Object.assign(new Error("x"), { status: 409, code: "FRAME-008", data: { code: "FRAME-008" } });
    expect(describeComposeFailure(error)).toEqual({
      message: "이 프레임은 아직 촬영에 쓸 수 없어요. 곧 열릴 예정이에요.",
      retryable: false,
    });
  });

  // 원본을 서버가 잃었거나(SOURCE_*) 재접수가 바닥나도(DISPATCH_EXHAUSTED) 다시 찍을 일은 아니다 — 원본은 기기에 있고,
  // 다시 시도는 그것을 다시 올려 새 작업으로 만든다.
  it.each(["UNKNOWN", "RENDER_FAILED", "OUTPUT_CONFLICT", "SOURCE_MISSING", "SOURCE_UNREADABLE", "DISPATCH_EXHAUSTED", "SOMETHING_NEW"])(
    "실패 코드 %s 는 다시 시도한다",
    (code) => {
      const error = jest.spyOn(console, "error").mockImplementation(() => {});
      expect(describeComposeFailure(new ComposeFailedError("x", code))).toEqual(RETRY);
      error.mockRestore();
    },
  );

  it("사유는 버리되 콘솔에는 남긴다 — 원인 추적을 잃지 않게", () => {
    const error = jest.spyOn(console, "error").mockImplementation(() => {});

    describeComposeFailure(new ComposeFailedError("RetriesExhausted"));

    expect(error).toHaveBeenCalledWith(
      expect.stringContaining("RetriesExhausted"),
    );

    error.mockRestore();
  });
});

// Codex #567: 자유 칸 프레임의 원본을 고정 슬롯 비율로 자르면 서버가 칸 비율로 한 번 더 잘라 미리보기와 구도가 달라진다.
describe("composeFourcutOnServer — 자유 사진 칸(P5)", () => {
  const cell = (shotIndex: number, width: number, height: number) => ({
    x: 0, y: 0, width, height, rotation: 0, shape: { type: "ELLIPSE" as const }, shotIndex,
  });

  /** 굽기 캔버스가 컨텍스트를 얻는 순간의 크기. */
  function canvasSizes() {
    const sizes: Array<[number, number]> = [];
    const getContext = jest.mocked(HTMLCanvasElement.prototype.getContext);
    const fake = getContext.getMockImplementation() as (this: HTMLCanvasElement, ...args: unknown[]) => unknown;
    getContext.mockImplementation(function (this: HTMLCanvasElement, ...args: unknown[]) {
      sizes.push([this.width, this.height]);
      return fake.apply(this, args);
    } as typeof HTMLCanvasElement.prototype.getContext);
    return sizes;
  }

  it("원본 i 를 shotIndex 가 i 인 칸의 크기로 가공해 올린다", async () => {
    mockGetFrame.mockResolvedValue({
      frameId: 99,
      frameType: "CLASSIC",
      components: [],
      cells: [cell(2, 800, 800), cell(0, 1000, 500), cell(3, 600, 900), cell(1, 1200, 1200)],
    });
    const sizes = canvasSizes();
    await compose({ remoteFrameId: 99 });
    expect(sizes).toEqual([[1000, 500], [1200, 1200], [800, 800], [600, 900]]);
  });

  it("칸이 넷이 아니거나 순번이 어긋나면 고정 슬롯으로 자른다", async () => {
    mockGetFrame.mockResolvedValue({
      frameId: 99,
      frameType: "CLASSIC",
      components: [],
      cells: [cell(0, 800, 800), cell(0, 1000, 500), cell(3, 600, 900), cell(1, 1200, 1200)],
    });
    const sizes = canvasSizes();
    await compose({ remoteFrameId: 99 });
    expect(sizes).toEqual(Array(4).fill([1700, 1200]));
  });
});

/*
  아래는 2026-12-25 실행 흔적(jest 커버리지)에서 한 번도 지나가지 않은 갈래다. 완성 화면(app/create/result/page.tsx)과
  비회원 인계(components/guest/GuestTrialBridge.tsx)가 이 판정으로 문구와 「다시 시도」를 정한다.
*/
describe("describeComposeFailure — 서버 응답 코드로 가르는 갈래", () => {
  /** apiClient 가 던지는 모양(lib/clientApi.ts) — status·code 가 오류에 붙는다. */
  const apiError = (status: number, code?: string) => Object.assign(new Error("Request failed"), { status, ...(code ? { code } : {}) });

  it("쓸 수 있는 시스템 프레임이 없으면 다른 프레임을 고르게 한다 — 다시 눌러도 같다", () => {
    expect(describeComposeFailure(new SystemFrameMissingError())).toEqual({
      message: "이 프레임으로는 아직 저장할 수 없어요. 다른 프레임을 골라 주세요.",
      retryable: false,
    });
  });

  it("폴링 시간 초과는 다시 시도하되 새 작업으로 만들지 않는다 — 진행 중인 작업을 이어받는다", () => {
    expect(describeComposeFailure(new ComposeTimeoutError())).toEqual({
      message: "합성이 예상보다 오래 걸려요. 잠시 후 다시 시도해 주세요.",
      retryable: true,
    });
  });

  it.each([
    ["GEN-002", 400],
    ["GEN-003", 400],
  ])("%s 는 프레임을 다시 저장하게 한다 — 다시 눌러도 같다", (code, status) => {
    expect(describeComposeFailure(apiError(status, code))).toEqual({
      message: "프레임에 넣은 스티커나 글자를 서버가 읽지 못했어요. 프레임 꾸미기에서 다시 저장한 뒤 시도해 주세요.",
      retryable: false,
    });
  });

  it.each([
    ["GEN-031 (남의 프레임·없는 프레임)", apiError(400, "GEN-031")],
    ["코드 없는 404", apiError(404)],
    ["모르는 코드의 404", apiError(404, "FRAME-999")],
  ])("%s 는 프레임을 다시 고르게 한다", (_label, error) => {
    expect(describeComposeFailure(error)).toEqual({
      message: "고른 프레임을 찾을 수 없어요. 프레임을 다시 골라 주세요.",
      retryable: false,
    });
  });

  it("요금제 코드(SUBS-*)는 그 코드의 문구를 쓰고 다시 시도하지 않는다", () => {
    expect(describeComposeFailure(apiError(403, "SUBS-004"))).toEqual({
      message: "이용 중인 구독이 없어요.",
      retryable: false,
    });
  });

  it.each([
    ["문구표에 없는 SUBS-* 코드", apiError(400, "SUBS-999")],
    ["코드 없는 403", apiError(403)],
  ])("%s 는 요금제 폴백 문구를 쓴다", (_label, error) => {
    expect(describeComposeFailure(error)).toEqual({
      message: "지금 요금제로는 저장할 수 없어요.",
      retryable: false,
    });
  });

  it.each([
    ["코드 없는 500", apiError(500), "이미지를 준비하지 못했어요. 다시 시도해 주세요."],
    ["문구가 있는 서버 코드(GEN-091)", apiError(500, "GEN-091"), "서버에 문제가 생겼어요. 잠시 후 다시 시도해 주세요."],
    ["일반 오류(업로드 중 네트워크 끊김)", new TypeError("Failed to fetch"), "이미지를 준비하지 못했어요. 다시 시도해 주세요."],
    ["오류가 아닌 값", "boom", "이미지를 준비하지 못했어요. 다시 시도해 주세요."],
    ["없음", undefined, "이미지를 준비하지 못했어요. 다시 시도해 주세요."],
  ])("그 밖(%s)은 다시 시도할 수 있다", (_label, error, message) => {
    expect(describeComposeFailure(error)).toEqual({ message, retryable: true });
  });

  it("갈래의 순서 — 400 대 검증 코드가 404 판정보다 먼저다", () => {
    expect(describeComposeFailure(apiError(404, "GEN-002")).message).toBe(
      "프레임에 넣은 스티커나 글자를 서버가 읽지 못했어요. 프레임 꾸미기에서 다시 저장한 뒤 시도해 주세요.",
    );
  });
});

describe("composeFourcutOnServer — 배경색을 보냈다가 거절당하면", () => {
  const KEYS = [1, 2, 3, 4].map((n) => `uploads/users/me/fourcuts/sources/source-${n}.jpg`);
  const apiError = (status: number, code: string) => Object.assign(new Error("Request failed"), { status, code });

  beforeEach(() => {
    mockListAllFrames.mockResolvedValue([{ frameId: 6, frameType: "CLASSIC", isSystem: true }]);
  });

  it("기본 프레임은 고른 색을 요청에 싣는다", async () => {
    await compose({ backgroundColor: "#111827" });

    expect(mockRequestCompose).toHaveBeenCalledTimes(1);
    expect(mockRequestCompose).toHaveBeenCalledWith({ frameId: 6, sourceKeys: KEYS, idempotencyKey: "web-fixed-key", backgroundColor: "#111827" });
  });

  it.each(["GEN-002", "GEN-003"])("%s 면 같은 멱등키로 색만 빼고 한 번 더 보낸다 — 원본은 다시 올리지 않는다", async (code) => {
    mockRequestCompose.mockRejectedValueOnce(apiError(400, code));

    await expect(compose({ backgroundColor: "#111827" })).resolves.toEqual({ mediaId: 42 });

    expect(mockRequestCompose.mock.calls.map(([body]) => body)).toEqual([
      { frameId: 6, sourceKeys: KEYS, idempotencyKey: "web-fixed-key", backgroundColor: "#111827" },
      { frameId: 6, sourceKeys: KEYS, idempotencyKey: "web-fixed-key" },
    ]);
    expect(mockUpload).toHaveBeenCalledTimes(4);
  });

  it("색을 뺀 요청까지 거절되면 그 오류를 그대로 던진다 — 세 번째는 없다", async () => {
    const second = apiError(400, "GEN-003");
    mockRequestCompose.mockRejectedValueOnce(apiError(400, "GEN-002")).mockRejectedValueOnce(second);

    await expect(compose({ backgroundColor: "#111827" })).rejects.toBe(second);
    expect(mockRequestCompose).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["요금제 거절", apiError(403, "SUBS-004")],
    ["서버 오류", apiError(500, "GEN-091")],
  ])("다른 실패(%s)는 다시 보내지 않고 그대로 던진다", async (_label, error) => {
    mockRequestCompose.mockRejectedValueOnce(error);

    await expect(compose({ backgroundColor: "#111827" })).rejects.toBe(error);
    expect(mockRequestCompose).toHaveBeenCalledTimes(1);
  });

  it("색 없이 보낸 요청이 400 이면 다시 보내지 않는다", async () => {
    const error = apiError(400, "GEN-002");
    mockRequestCompose.mockRejectedValueOnce(error);

    await expect(compose()).rejects.toBe(error);
    expect(mockRequestCompose).toHaveBeenCalledTimes(1);
  });

  it("꾸민 프레임에는 색을 골랐어도 싣지 않는다 — 저장된 배경이 이미지면 400 이다", async () => {
    await compose({ remoteFrameId: 99, backgroundColor: "#111827" });

    expect(mockRequestCompose).toHaveBeenCalledWith({ frameId: 99, sourceKeys: KEYS, idempotencyKey: "web-fixed-key" });
  });
});

describe("composeFourcutOnServer — 끝났는데 결과가 없으면", () => {
  beforeEach(() => {
    mockListAllFrames.mockResolvedValue([{ frameId: 6, frameType: "CLASSIC", isSystem: true }]);
  });

  it.each([
    ["폴링이 mediaId 없는 DONE 을 주면", () => mockWaitForCompose.mockResolvedValueOnce({ jobId: 7, status: "DONE" })],
    ["접수 응답이 mediaId 가 null 인 DONE 이면", () => mockRequestCompose.mockResolvedValueOnce({ jobId: 7, status: "DONE", mediaId: null })],
  ])("%s 완성으로 넘기지 않고 던진다", async (_label, arrange) => {
    arrange();

    await expect(compose()).rejects.toThrow("compose finished without a mediaId");
  });

  it("그 오류는 다시 시도할 수 있는 일반 실패로 안내된다", () => {
    expect(describeComposeFailure(new Error("compose finished without a mediaId"))).toEqual({
      message: "이미지를 준비하지 못했어요. 다시 시도해 주세요.",
      retryable: true,
    });
  });

  it("폴링이 시간 초과로 끝나면 그 오류를 그대로 던진다", async () => {
    const timeout = new ComposeTimeoutError();
    mockWaitForCompose.mockRejectedValueOnce(timeout);

    await expect(compose()).rejects.toBe(timeout);
  });

  it("쓸 프레임이 정해지지 않았으면(둘 다 없음) 원본을 올리기 전에 끊는다", async () => {
    await expect(compose({ frameId: null })).rejects.toBeInstanceOf(SystemFrameMissingError);
    expect(mockUpload).not.toHaveBeenCalled();
    expect(mockRequestCompose).not.toHaveBeenCalled();
  });
});
