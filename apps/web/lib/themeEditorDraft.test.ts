/**
 * 초안 저장의 dataURL 캐시가 편집 세션 안에 갇히는지 본다.
 *
 * 캐시는 모듈 전역이라 화면을 떠나도 살아 있고, 담는 것은 원본 크기의 base64 문자열이다
 * (`addPhotoAssets` 는 고른 파일을 줄이지 않고 그대로 `createObjectURL` 한다).
 * 개수 상한만으로는 바이트가 안 잡혀서, 상한과 세션 종료 정리를 둘 다 확인한다.
 */
import type { EditorComponent } from "@/lib/types/themeEditor";

type DraftModule = typeof import("@/lib/themeEditorDraft");

const OWNER = "Opwxk27uADEJ";
const DRAFT_KEY = `harucut:theme-editor-draft:v2:${OWNER}:classic-4`;

/** src 별 원본 바이트 수. base64 는 이 값의 약 4/3 이 된다. */
let bodyBytes = new Map<string, number>();
let fetchMock: jest.Mock;

function photoComponent(id: string, source: string): EditorComponent {
  return {
    id,
    type: "PHOTO",
    source,
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    scale: 1,
    rotation: 0,
    zIndex: 0,
  };
}

function saveInput(sources: string[]) {
  return {
    ownerId: OWNER,
    frameId: "classic-4" as const,
    backgroundColor: "#ffffff",
    background: { type: "COLOR" as const, value: "#ffffff" },
    cellCutouts: [false, false, false, false],
    components: sources.map((src, i) => photoComponent(`c${i}`, src)),
    now: 1_700_000_000_000,
  };
}

function fetchCountFor(src: string) {
  return fetchMock.mock.calls.filter((call) => call[0] === src).length;
}

async function loadModule(): Promise<DraftModule> {
  jest.resetModules();
  return await import("@/lib/themeEditorDraft");
}

beforeEach(() => {
  jest.spyOn(Date, "now").mockReturnValue(1_700_000_002_000);
  window.localStorage.clear();
  bodyBytes = new Map();
  fetchMock = jest.fn(async (src: string) => ({
    blob: async () =>
      new Blob(["x".repeat(bodyBytes.get(src) ?? 1_000)], { type: "image/jpeg" }),
  }));
  global.fetch = fetchMock as unknown as typeof fetch;
});

afterEach(() => jest.restoreAllMocks());

test("하루가 지난 초안과 비정상 시각의 초안을 지운다", async () => {
  const { saveEditorDraft, loadEditorDraft } = await loadModule();
  await saveEditorDraft(saveInput(["data:image/png;base64,eA=="]));
  expect(loadEditorDraft(OWNER, "classic-4")).not.toBeNull();
  jest.spyOn(Date, "now").mockReturnValue(1_700_000_000_000 + 86_400_001);
  expect(loadEditorDraft(OWNER, "classic-4")).toBeNull();
  expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
});

describe("saveEditorDraft 의 dataURL 캐시", () => {
  it("같은 blob 을 다시 저장할 때는 다시 읽지 않는다(캐시가 하는 일)", async () => {
    const { saveEditorDraft } = await loadModule();

    await saveEditorDraft(saveInput(["blob:a"]));
    await saveEditorDraft({ ...saveInput(["blob:a"]), now: 1_700_000_001_000 });

    // 경로 전체가 실제로 돌았는지 먼저 확인한다(조용히 삼켜지는 catch 가 있다).
    expect(window.localStorage.getItem(DRAFT_KEY)).toContain("data:image/jpeg;base64,");
    expect(fetchCountFor("blob:a")).toBe(1);
  });

  it("편집 세션이 끝나면(clearEditorDraft) 캐시도 비운다", async () => {
    const { saveEditorDraft, clearEditorDraft } = await loadModule();

    await saveEditorDraft(saveInput(["blob:a"]));
    expect(fetchCountFor("blob:a")).toBe(1);

    // 나갈 때 스토어 reset 이 blob: 을 해제하므로 남은 항목은 다시 조회되지 않는 죽은 메모리다.
    clearEditorDraft();

    await saveEditorDraft(saveInput(["blob:a"]));
    expect(fetchCountFor("blob:a")).toBe(2);
  });

  it("바이트 예산을 넘으면 오래된 항목을 버린다(개수만으로는 안 잡힌다)", async () => {
    const { saveEditorDraft } = await loadModule();

    // 폰 사진 크기의 원본 세 장. 개수는 상한(24) 한참 아래지만 base64 합계는 예산을 넘는다.
    for (const src of ["blob:a", "blob:b", "blob:c"]) bodyBytes.set(src, 13_000_000);

    await saveEditorDraft(saveInput(["blob:a", "blob:b", "blob:c"]));
    await saveEditorDraft({
      ...saveInput(["blob:a", "blob:b", "blob:c"]),
      now: 1_700_000_001_000,
    });

    // 예산이 없으면 셋 다 캐시에 남아 두 번째 저장에서 한 번도 안 읽는다.
    expect(fetchCountFor("blob:a")).toBeGreaterThan(1);
    /*
      예산(32MB)을 넘기려면 base64 합계가 그보다 커야 해서 39MB 를 실제로 인코딩한다.
      jsdom 에서 그 자체가 몇 초 걸리고, 전체 스위트를 병렬로 돌리면 기본 5초를 넘긴다.
      데이터를 줄이면 예산을 안 넘어 검사가 무의미해지므로 시간을 늘린다.
    */
  }, 30_000);

  it("초안 용량 초과로 저장을 건너뛰어도 캐시는 세션 안에 남는다", async () => {
    const { saveEditorDraft } = await loadModule();

    // 4.5MB 초안 제한을 넘기는 한 장. 저장은 취소되지만 세션은 이어진다.
    bodyBytes.set("blob:big", 5_000_000);

    await saveEditorDraft(saveInput(["blob:big"]));
    expect(window.localStorage.getItem(DRAFT_KEY)).toBeNull();

    await saveEditorDraft({ ...saveInput(["blob:big"]), now: 1_700_000_001_000 });

    // 여기서 캐시를 비우면 디바운스마다 사진을 전부 다시 인코딩한다.
    expect(fetchCountFor("blob:big")).toBe(1);
  });
  it("늦게 끝난 변환이 최신 초안을 덮지 않는다", async () => {
    const { saveEditorDraft, loadEditorDraft } = await loadModule();
    let finish!: (value: { blob: () => Promise<Blob> }) => void;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const older = saveEditorDraft(saveInput(["blob:slow"]));
    await saveEditorDraft({
      ...saveInput(["data:image/png;base64,bmV3"]),
      now: 1_700_000_002_000,
    });
    finish({ blob: async () => new Blob(["old"], { type: "image/png" }) });
    await older;
    expect(loadEditorDraft(OWNER, "classic-4")?.components[0].source).toBe("data:image/png;base64,bmV3");
  });

  it("삭제 중이던 변환은 초안과 캐시를 되살리지 않는다", async () => {
    const { saveEditorDraft, clearEditorDraft } = await loadModule();
    let finish!: (value: { blob: () => Promise<Blob> }) => void;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const saving = saveEditorDraft(saveInput(["blob:slow"]));
    clearEditorDraft();
    finish({ blob: async () => new Blob(["old"], { type: "image/png" }) });
    await saving;
    expect(window.localStorage.getItem(DRAFT_KEY)).toBeNull();
    await saveEditorDraft(saveInput(["blob:slow"]));
    expect(fetchCountFor("blob:slow")).toBe(2);
  });

  it("늦게 끝난 용량 초과 초안이 최신 초안을 지우지 않는다", async () => {
    const { saveEditorDraft, loadEditorDraft } = await loadModule();
    let finish!: (value: { blob: () => Promise<Blob> }) => void;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const older = saveEditorDraft({
      ...saveInput(["blob:slow"]),
      backgroundColor: "x".repeat(4_500_001),
    });
    await saveEditorDraft(saveInput(["data:image/png;base64,bmV3"]));
    finish({ blob: async () => new Blob(["old"], { type: "image/png" }) });
    await older;
    expect(loadEditorDraft(OWNER, "classic-4")?.components[0].source).toBe("data:image/png;base64,bmV3");
  });
});

describe("초안은 계정 × 프레임 종류마다 따로 둔다", () => {
  const OTHER = "OtherUser0001";

  // 공용 기기에서 앞 사람이 로그아웃하지 않고 떠나도, 다음 사람이 그 사진을 복원하면 안 된다.
  it("다른 계정의 초안은 복원하지 않고, 내가 저장할 때 지운다", async () => {
    const { saveEditorDraft, loadEditorDraft } = await loadModule();
    await saveEditorDraft({ ...saveInput(["data:image/png;base64,eA=="]), ownerId: OTHER });
    expect(loadEditorDraft(OWNER, "classic-4")).toBeNull();
    expect(loadEditorDraft(OTHER, "classic-4")).not.toBeNull();

    await saveEditorDraft(saveInput([]));
    expect(loadEditorDraft(OTHER, "classic-4")).toBeNull();
    expect(loadEditorDraft(OWNER, "classic-4")).not.toBeNull();
  });

  it("프레임 종류가 다르면 서로 덮지 않는다", async () => {
    const { saveEditorDraft, loadEditorDraft } = await loadModule();
    await saveEditorDraft({ ...saveInput([]), backgroundColor: "#111111" });
    await saveEditorDraft({ ...saveInput([]), frameId: "grid-4", backgroundColor: "#222222" });

    expect(loadEditorDraft(OWNER, "classic-4")?.backgroundColor).toBe("#111111");
    expect(loadEditorDraft(OWNER, "grid-4")?.backgroundColor).toBe("#222222");
  });

  it("모든 초안의 합이 예산을 넘으면 이 계정의 오래된 초안부터 버린다", async () => {
    const { saveEditorDraft, loadEditorDraft } = await loadModule();
    bodyBytes.set("blob:old", 2_000_000);
    bodyBytes.set("blob:new", 2_000_000);
    await saveEditorDraft({ ...saveInput(["blob:old"]), frameId: "grid-4", now: 1_700_000_000_000 });
    await saveEditorDraft({ ...saveInput(["blob:new"]), now: 1_700_000_001_000 });

    expect(loadEditorDraft(OWNER, "grid-4")).toBeNull();
    expect(loadEditorDraft(OWNER, "classic-4")).not.toBeNull();
  });

  it("버리기(discard)는 그 프레임의 초안만 지운다", async () => {
    const { saveEditorDraft, loadEditorDraft, discardEditorDraft } = await loadModule();
    await saveEditorDraft(saveInput([]));
    await saveEditorDraft({ ...saveInput([]), frameId: "grid-4" });

    discardEditorDraft(OWNER, "classic-4");
    expect(loadEditorDraft(OWNER, "classic-4")).toBeNull();
    expect(loadEditorDraft(OWNER, "grid-4")).not.toBeNull();
  });

  // R5 5절: 계정·공간·프레임·버전별로 분리. 다른 기기가 먼저 저장한 뒤 옛 편집을 새 저장본 위에 되살리면 안 된다.
  it("저장본 초안은 프레임·버전별로 따로 두고, 같은 판형의 새 프레임 초안과 섞이지 않는다", async () => {
    const { saveEditorDraft, loadEditorDraft, discardEditorDraft } = await loadModule();
    const saved = { remoteFrameId: 7, version: 3 };
    await saveEditorDraft({ ...saveInput([]), backgroundColor: "111111" });
    await saveEditorDraft({ ...saveInput([]), backgroundColor: "222222", saved });

    expect(loadEditorDraft(OWNER, "classic-4")?.backgroundColor).toBe("111111");
    expect(loadEditorDraft(OWNER, "classic-4", saved)?.backgroundColor).toBe("222222");
    // 판형이 다르게 열려도 같은 저장본이면 찾는다(판형은 저장본이 정한다).
    expect(loadEditorDraft(OWNER, "grid-4", saved)?.backgroundColor).toBe("222222");
    // 버전이 바뀌었거나 다른 프레임이면 없다.
    expect(loadEditorDraft(OWNER, "classic-4", { remoteFrameId: 7, version: 4 })).toBeNull();
    expect(loadEditorDraft(OWNER, "classic-4", { remoteFrameId: 8, version: 3 })).toBeNull();

    discardEditorDraft(OWNER, "classic-4", saved);
    expect(loadEditorDraft(OWNER, "classic-4", saved)).toBeNull();
    expect(loadEditorDraft(OWNER, "classic-4")?.backgroundColor).toBe("111111");
  });

  it("로그아웃 정리(clearEditorDraft)는 모든 계정의 초안을 지운다", async () => {
    const { saveEditorDraft, loadEditorDraft, clearEditorDraft } = await loadModule();
    await saveEditorDraft(saveInput([]));
    window.localStorage.setItem("harucut:theme-editor-draft:v1", "{}");

    clearEditorDraft();
    expect(loadEditorDraft(OWNER, "classic-4")).toBeNull();
    expect(window.localStorage.getItem("harucut:theme-editor-draft:v1")).toBeNull();
  });
});

describe("Codex 리뷰 반영", () => {
  // #527 · #528: 자산으로 올린 뒤 source 는 key, renderUrl 만 이 기기의 blob 이다. blob 은 새로고침하면 죽는다.
  it("올린 사진의 blob renderUrl 도 dataURL 로 남긴다", async () => {
    const { saveEditorDraft, loadEditorDraft } = await loadModule();
    const uploaded = { ...photoComponent("c0", "uploads/users/me/assets/As1.png"), renderUrl: "blob:local-photo", assetId: "As1" };
    await saveEditorDraft({ ...saveInput([]), components: [uploaded] });

    const restored = loadEditorDraft(OWNER, "classic-4")!.components[0];
    expect(restored.source).toBe("uploads/users/me/assets/As1.png");
    expect(restored.renderUrl).toMatch(/^data:image\//);
  });

  // #534: 공간을 붙인 주인 값을 다른 계정으로 보고 같은 계정의 다른 공간 초안을 지웠다.
  it("같은 계정의 다른 공간·개인 초안은 남기고 다른 계정 것만 지운다", async () => {
    const { saveEditorDraft, loadEditorDraft, draftOwnerKey } = await loadModule();
    // 앞 사람이 남긴 초안 → 내가 개인·공간 A 를 편집 → 공간 B 를 편집.
    await saveEditorDraft({ ...saveInput([]), ownerId: "OtherUser0001" });
    await saveEditorDraft({ ...saveInput([]), ownerId: OWNER });
    await saveEditorDraft({ ...saveInput([]), ownerId: draftOwnerKey(OWNER, "WsA") });
    await saveEditorDraft({ ...saveInput([]), ownerId: draftOwnerKey(OWNER, "WsB") });

    expect(loadEditorDraft(OWNER, "classic-4")).not.toBeNull();
    expect(loadEditorDraft(draftOwnerKey(OWNER, "WsA"), "classic-4")).not.toBeNull();
    expect(loadEditorDraft("OtherUser0001", "classic-4")).toBeNull();
  });
});

/*
  3차 정리(2026-12-25) — 한 번도 실행된 적 없던 갈래를 지금 동작 그대로 묶는다.
  초안은 localStorage 에 남는 값이라 예전 판이 쓴 것·손으로 고친 것이 실제로 들어온다.
*/
describe("못 쓰는 초안을 읽을 때", () => {
  const stored = (over: Record<string, unknown>) =>
    JSON.stringify({
      ownerId: OWNER,
      frameId: "classic-4",
      backgroundColor: "#ffffff",
      background: { type: "COLOR", value: "#ffffff" },
      cellCutouts: [false, false, false, false],
      components: [],
      savedAt: 1_700_000_000_000,
      ...over,
    });

  it("성한 초안은 그대로 돌려준다(아래 표의 기준선)", async () => {
    const { loadEditorDraft } = await loadModule();
    localStorage.setItem(DRAFT_KEY, stored({}));
    expect(loadEditorDraft(OWNER, "classic-4")?.frameId).toBe("classic-4");
  });

  // 모양이 깨진 것은 돌려주지 않되 **지우지는 않는다** — 다음 저장이 같은 키를 덮어쓴다.
  it.each([
    ["JSON 이 아님", "{not json"],
    ["null", "null"],
    ["프레임 종류 없음", stored({ frameId: undefined })],
    ["프레임 종류가 빈 글자", stored({ frameId: "" })],
    ["components 가 배열이 아님", stored({ components: { 0: "x" } })],
    ["components 없음", stored({ components: undefined })],
  ])("%s → null, 보관물은 그 자리에 남는다", async (_label, raw) => {
    const { loadEditorDraft } = await loadModule();
    localStorage.setItem(DRAFT_KEY, raw);
    expect(loadEditorDraft(OWNER, "classic-4")).toBeNull();
    expect(localStorage.getItem(DRAFT_KEY)).toBe(raw);
  });

  // 키가 같아도 본문의 주인·대상이 다르면 쓰지 않고 **지운다**.
  it.each([
    ["본문의 주인이 다른 계정", stored({ ownerId: "OtherUser0001" })],
    ["본문의 주인이 없음", stored({ ownerId: undefined })],
    ["본문의 프레임 종류가 다름", stored({ frameId: "grid-4" })],
    ["새 프레임 키인데 본문은 저장본 초안", stored({ saved: { remoteFrameId: 7, version: 3 } })],
  ])("%s → null 이고 지운다", async (_label, raw) => {
    const { loadEditorDraft } = await loadModule();
    localStorage.setItem(DRAFT_KEY, raw);
    expect(loadEditorDraft(OWNER, "classic-4")).toBeNull();
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
  });

  it.each([
    ["본문에 저장본 범위가 없음", stored({})],
    ["본문의 프레임 번호가 다름", stored({ saved: { remoteFrameId: 8, version: 3 } })],
    ["본문의 버전이 다름", stored({ saved: { remoteFrameId: 7, version: 4 } })],
    ["본문의 버전이 null", stored({ saved: { remoteFrameId: 7, version: null } })],
  ])("저장본 키인데 %s → null 이고 지운다", async (_label, raw) => {
    const { loadEditorDraft } = await loadModule();
    const key = `harucut:theme-editor-draft:v2:${OWNER}:saved:7:3`;
    localStorage.setItem(key, raw);
    expect(loadEditorDraft(OWNER, "classic-4", { remoteFrameId: 7, version: 3 })).toBeNull();
    expect(localStorage.getItem(key)).toBeNull();
  });

  it("버전이 없는 저장본 초안은 키에 none 을 쓰고 null 끼리 맞춘다", async () => {
    const { saveEditorDraft, loadEditorDraft } = await loadModule();
    const saved = { remoteFrameId: 7, version: null };
    await saveEditorDraft({ ...saveInput([]), saved });
    expect(localStorage.getItem(`harucut:theme-editor-draft:v2:${OWNER}:saved:7:none`)).not.toBeNull();
    expect(loadEditorDraft(OWNER, "classic-4", saved)?.saved).toEqual(saved);
  });

  it("주인 값은 키에서 URL 인코딩한다(공간을 붙인 @ 포함)", async () => {
    const { saveEditorDraft, draftOwnerKey } = await loadModule();
    expect(draftOwnerKey(OWNER)).toBe(OWNER);
    expect(draftOwnerKey(OWNER, null)).toBe(OWNER);
    expect(draftOwnerKey(OWNER, "")).toBe(OWNER);
    expect(draftOwnerKey(OWNER, "WsA")).toBe(`${OWNER}@WsA`);
    await saveEditorDraft({ ...saveInput([]), ownerId: draftOwnerKey(OWNER, "WsA") });
    expect(localStorage.getItem(`harucut:theme-editor-draft:v2:${OWNER}%40WsA:classic-4`)).not.toBeNull();
  });
});

describe("저장할 때 남기는 것", () => {
  it("이 기기의 배경 그림(blob:)은 dataURL 로 바꿔 남기고, 올린 배경 주소는 그대로 둔다", async () => {
    const { saveEditorDraft, loadEditorDraft } = await loadModule();
    await saveEditorDraft({ ...saveInput([]), background: { type: "IMAGE", url: "blob:bg", opacity: 0.5 } });
    const local = loadEditorDraft(OWNER, "classic-4")!.background;
    expect(local.type === "IMAGE" && local.url).toMatch(/^data:image\/jpeg;base64,/);
    expect(local).toMatchObject({ type: "IMAGE", opacity: 0.5 });

    await saveEditorDraft({
      ...saveInput([]),
      background: { type: "IMAGE", url: "https://cdn.example.com/bg.png" },
      now: 1_700_000_001_000,
    });
    expect(loadEditorDraft(OWNER, "classic-4")!.background).toEqual({ type: "IMAGE", url: "https://cdn.example.com/bg.png" });
    expect(fetchCountFor("https://cdn.example.com/bg.png")).toBe(0);
  });

  it("자유 사진 칸은 있을 때만 남긴다(null·생략이면 키가 없다)", async () => {
    const { saveEditorDraft, loadEditorDraft } = await loadModule();
    const cells = [{ x: 0, y: 0, width: 100, height: 100, rotation: 0, shape: { type: "ELLIPSE" as const }, shotIndex: 0 }];
    await saveEditorDraft({ ...saveInput([]), cells });
    expect(loadEditorDraft(OWNER, "classic-4")?.cells).toEqual(cells);

    await saveEditorDraft({ ...saveInput([]), cells: null, now: 1_700_000_001_000 });
    expect(JSON.parse(localStorage.getItem(DRAFT_KEY)!)).not.toHaveProperty("cells");
  });

  it("글자 레이어는 source 가 있어도 바꾸지 않는다", async () => {
    const { saveEditorDraft, loadEditorDraft } = await loadModule();
    const text = { ...photoComponent("t0", "blob:not-read"), type: "TEXT" } as EditorComponent;
    await saveEditorDraft({ ...saveInput([]), components: [text] });
    expect(loadEditorDraft(OWNER, "classic-4")!.components[0].source).toBe("blob:not-read");
    expect(fetchCountFor("blob:not-read")).toBe(0);
  });

  it("시각만 다른 같은 내용은 다시 쓰지 않는다", async () => {
    const { saveEditorDraft } = await loadModule();
    const setItem = jest.spyOn(Storage.prototype, "setItem");
    await saveEditorDraft(saveInput([]));
    await saveEditorDraft({ ...saveInput([]), now: 1_700_000_001_000 });
    expect(setItem).toHaveBeenCalledTimes(1);
    expect(JSON.parse(localStorage.getItem(DRAFT_KEY)!).savedAt).toBe(1_700_000_000_000);

    await saveEditorDraft({ ...saveInput([]), backgroundColor: "#000000", now: 1_700_000_002_000 });
    expect(setItem).toHaveBeenCalledTimes(2);
  });

  it("원본을 못 읽으면 던지지 않고, 앞서 남긴 초안도 건드리지 않는다", async () => {
    const { saveEditorDraft, loadEditorDraft } = await loadModule();
    await saveEditorDraft({ ...saveInput([]), backgroundColor: "#111111" });
    fetchMock.mockRejectedValueOnce(new Error("revoked"));
    await expect(saveEditorDraft({ ...saveInput(["blob:gone"]), now: 1_700_000_001_000 })).resolves.toBeUndefined();
    expect(loadEditorDraft(OWNER, "classic-4")?.backgroundColor).toBe("#111111");
  });

  it("초안이 아닌 키는 저장·정리 어느 쪽에서도 건드리지 않는다", async () => {
    const { saveEditorDraft, clearEditorDraft } = await loadModule();
    localStorage.setItem("harucut-web-color-theme", "dark");
    await saveEditorDraft(saveInput([]));
    clearEditorDraft();
    expect(localStorage.getItem("harucut-web-color-theme")).toBe("dark");
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
  });
});

describe("자리 만들기 — 같은 계정의 깨진 초안", () => {
  const SIBLING = `harucut:theme-editor-draft:v2:${OWNER}:grid-4`;

  it("예산 안이면 읽을 수 없는 초안도 지우지 않는다", async () => {
    const { saveEditorDraft } = await loadModule();
    localStorage.setItem(SIBLING, "{broken");
    await saveEditorDraft(saveInput([]));
    expect(localStorage.getItem(SIBLING)).toBe("{broken");
  });

  // 시각을 못 읽으면 0 으로 본다 — 가장 오래된 것으로 쳐서 제일 먼저 버린다.
  it("예산을 넘으면 시각을 못 읽는 초안을 성한 초안보다 먼저 버린다", async () => {
    const { saveEditorDraft, loadEditorDraft } = await loadModule();
    const saved = { remoteFrameId: 7, version: 1 };
    bodyBytes.set("blob:a", 1_400_000);
    bodyBytes.set("blob:b", 1_400_000);
    await saveEditorDraft({ ...saveInput(["blob:a"]), saved, now: 1_700_000_000_000 });
    localStorage.setItem(SIBLING, `{"savedAt":"어제",${"x".repeat(1_000_000)}`);

    await saveEditorDraft({ ...saveInput(["blob:b"]), now: 1_700_000_001_000 });

    expect(localStorage.getItem(SIBLING)).toBeNull();
    expect(loadEditorDraft(OWNER, "classic-4", saved)).not.toBeNull();
    expect(loadEditorDraft(OWNER, "classic-4")).not.toBeNull();
  });
});

describe("자리 만들기 — 시각이 숫자가 아닌 초안", () => {
  // JSON 은 성한데 savedAt 이 숫자가 아니면 0(가장 오래됨)으로 본다.
  it("예산을 넘으면 성한 초안보다 먼저 버린다", async () => {
    const { saveEditorDraft, loadEditorDraft } = await loadModule();
    const sibling = `harucut:theme-editor-draft:v2:${OWNER}:grid-4`;
    const saved = { remoteFrameId: 7, version: 1 };
    bodyBytes.set("blob:a", 1_400_000);
    bodyBytes.set("blob:b", 1_400_000);
    await saveEditorDraft({ ...saveInput(["blob:a"]), saved, now: 1_700_000_000_000 });
    localStorage.setItem(sibling, JSON.stringify({ savedAt: "어제", pad: "x".repeat(1_000_000) }));

    await saveEditorDraft({ ...saveInput(["blob:b"]), now: 1_700_000_001_000 });

    expect(localStorage.getItem(sibling)).toBeNull();
    expect(loadEditorDraft(OWNER, "classic-4", saved)).not.toBeNull();
  });
});

describe("늦게 끝난 저장 — 어느 단계에서 뒤처졌든 최신 초안을 덮지 않는다", () => {
  type Finish = (value: { blob: () => Promise<Blob> }) => void;
  const slowOnce = () => {
    let finish!: Finish;
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    return () => finish({ blob: async () => new Blob(["old"], { type: "image/png" }) });
  };

  it("첫 사진을 읽는 사이 뒤처지면 다음 사진은 읽지도 않는다", async () => {
    const { saveEditorDraft, loadEditorDraft } = await loadModule();
    const finish = slowOnce();
    const older = saveEditorDraft(saveInput(["blob:slow", "blob:second"]));
    await saveEditorDraft({ ...saveInput(["data:image/png;base64,bmV3"]), now: 1_700_000_002_000 });
    finish();
    await older;
    expect(loadEditorDraft(OWNER, "classic-4")?.components.map((c) => c.source)).toEqual(["data:image/png;base64,bmV3"]);
    expect(fetchCountFor("blob:second")).toBe(0);
  });

  it("배경 그림을 읽는 사이 뒤처져도 쓰지 않는다", async () => {
    const { saveEditorDraft, loadEditorDraft } = await loadModule();
    const finish = slowOnce();
    const older = saveEditorDraft({ ...saveInput([]), background: { type: "IMAGE", url: "blob:slow-bg" } });
    await saveEditorDraft({ ...saveInput([]), backgroundColor: "#123456", now: 1_700_000_002_000 });
    finish();
    await older;
    const draft = loadEditorDraft(OWNER, "classic-4");
    expect(draft?.backgroundColor).toBe("#123456");
    expect(draft?.background).toEqual({ type: "COLOR", value: "#ffffff" });
  });

  it("버리기(discard) 뒤에 끝난 저장도 되살리지 않는다", async () => {
    const { saveEditorDraft, discardEditorDraft } = await loadModule();
    const finish = slowOnce();
    const saving = saveEditorDraft(saveInput(["blob:slow"]));
    discardEditorDraft(OWNER, "classic-4");
    finish();
    await saving;
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
  });
});

describe("dataUrlToFile", () => {
  it.each([
    ["data:image/jpeg;base64,cGhvdG8=", "image/jpeg", "photo"],
    ["data:image/png;base64,", "image/png", ""],
    // base64 표시가 없으면 MIME 을 못 읽어 PNG 로 본다. 본문은 그래도 base64 로 푼다.
    ["data:text/plain,cGhvdG8=", "image/png", "photo"],
    // 쉼표가 없으면 본문이 빈 것으로 본다.
    ["data:image/webp;base64", "image/webp", ""],
  ])("%s → %s", async (dataUrl, type, body) => {
    const { dataUrlToFile } = await loadModule();
    const file = dataUrlToFile(dataUrl, "shot.jpg");
    expect(file.name).toBe("shot.jpg");
    expect(file.type).toBe(type);
    expect(String.fromCharCode(...new Uint8Array(await file.arrayBuffer()))).toBe(body);
  });
});
