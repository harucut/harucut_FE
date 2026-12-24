import { hasLocalImages, parseServerDocument, toServerDocument } from "@/lib/serverEditorDocument";
import type { EditorComponent } from "@/lib/types/themeEditor";

function layer(extra: Partial<EditorComponent>): EditorComponent {
  return {
    id: "c",
    type: "PHOTO",
    source: "uploads/users/me/assets/As1.png",
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    scale: 1,
    rotation: 0,
    zIndex: 1,
    ...extra,
  } as EditorComponent;
}

const base = {
  frameId: "classic-4" as const,
  backgroundColor: "111827",
  background: { type: "COLOR" as const, value: "111827" },
  cellCutouts: [false, false, false, false],
};

describe("toServerDocument", () => {
  // 서버 초안은 256KB 상한이고 다른 기기에서 열린다 — 이 기기의 blob·dataURL 은 넣지 않는다.
  it("아직 안 올린 사진이나 배경이 있으면 만들지 않는다", () => {
    expect(toServerDocument({ ...base, components: [layer({ source: "blob:x" })] })).toBeNull();
    expect(
      toServerDocument({
        ...base,
        components: [],
        background: { type: "IMAGE", url: "blob:bg" },
        pendingBackgroundFile: new File(["x"], "bg.png"),
      }),
    ).toBeNull();
  });

  it("정적 스티커와 글자는 그대로 넣는다", () => {
    expect(
      hasLocalImages({
        ...base,
        components: [layer({ type: "STICKER", source: "/stickers/sticker-001.png" }), layer({ type: "TEXT", source: "안녕" })],
      }),
    ).toBe(false);
  });

  it("그릴 주소는 빼고, 문서가 쓰는 자산 id 를 모두 모은다", () => {
    const built = toServerDocument({
      ...base,
      background: { type: "IMAGE", key: "uploads/bg.png", assetId: "AsBg", url: "https://s3/bg" },
      components: [
        layer({ assetId: "As1", renderUrl: "blob:local" }),
        layer({ id: "t", type: "TEXT", source: "안녕", renderedAssetId: "AsT" }),
      ],
    })!;

    expect(built.document.components[0]).not.toHaveProperty("renderUrl");
    expect(built.document.background).toEqual({ type: "IMAGE", key: "uploads/bg.png", assetId: "AsBg" });
    // 빠뜨리면 정리 배치가 「아무도 안 쓴다」고 보고 지울 수 있다.
    expect(built.assetIds.sort()).toEqual(["As1", "AsBg", "AsT"]);
  });
});

describe("parseServerDocument", () => {
  const doc = { schemaVersion: 1, ...base, components: [] };

  it("이 판형의 문서만 읽는다", () => {
    expect(parseServerDocument(doc, "classic-4")).toMatchObject({ frameId: "classic-4" });
    expect(parseServerDocument(doc, "grid-4")).toBeNull();
  });

  // 반쯤 읽어 복원하면 잃는 레이어가 생겨도 사용자가 알 수 없다.
  it("모르는 schemaVersion 이나 모양은 버린다", () => {
    expect(parseServerDocument({ ...doc, schemaVersion: 2 }, "classic-4")).toBeNull();
    expect(parseServerDocument({ ...doc, components: "x" }, "classic-4")).toBeNull();
    expect(parseServerDocument("x", "classic-4")).toBeNull();
  });
});

// Codex 리뷰(#528): 올린 뒤에도 고른 파일이 남아 있어, 그 배경을 쓰는 동안 서버 초안이 한 번도 저장되지 않았다.
it("배경 파일이 남아 있어도 이미 올려 key 가 있으면 문서를 만든다", () => {
  const built = toServerDocument({
    frameId: "classic-4",
    backgroundColor: "111827",
    background: { type: "IMAGE", key: "uploads/bg.png", assetId: "AsBg", url: "blob:bg" },
    cellCutouts: [false, false, false, false],
    components: [],
    pendingBackgroundFile: new File(["x"], "bg.png"),
  });
  expect(built?.assetIds).toEqual(["AsBg"]);
});

// 자유 사진 칸(P5)도 서버 초안에 담긴다. 필드만 더했으므로 schemaVersion 은 그대로다.
describe("자유 사진 칸 초안", () => {
  const cells = [0, 1, 2, 3].map((i) => ({
    x: 150,
    y: 200 + i * 1280,
    width: 1700,
    height: 1200,
    rotation: i * 2,
    shape: { type: "RECT" as const, cornerRadius: 40 },
    shotIndex: 3 - i,
  }));

  it("칸이 있으면 담고, 읽을 때 모양이 맞을 때만 받는다", () => {
    const made = toServerDocument({ ...base, cells, components: [] });
    expect(made?.document.cells).toEqual(cells);
    expect(parseServerDocument(made?.document, "classic-4")?.cells).toEqual(cells);

    // 다른 앱 버전이 쓴 이상한 값은 버린다(고정 레이아웃으로 연다).
    const broken = { ...made!.document, cells: [{ x: "a" }] };
    expect(parseServerDocument(broken, "classic-4")).not.toHaveProperty("cells");
  });

  it("고정 레이아웃이면 키를 넣지 않는다", () => {
    expect(toServerDocument({ ...base, cells: null, components: [] })?.document).not.toHaveProperty("cells");
  });
});

// 3차 정리(2026-12-25) — 실행된 적 없던 갈래를 지금 동작 그대로 묶는다. 서버 초안은 다른 기기·다른 판이 쓴 문서다.
describe("parseServerDocument — 모양 표", () => {
  const doc = { schemaVersion: 1, ...base, components: [] };
  const cell = { x: 0, y: 0, width: 10, height: 10, rotation: 0, shotIndex: 0, shape: { type: "RECT", cornerRadius: 0 } };
  const cells = [0, 1, 2, 3].map((shotIndex) => ({ ...cell, shotIndex }));

  it.each([
    ["null", null],
    ["배열", [doc]],
    ["schemaVersion 이 글자", { ...doc, schemaVersion: "1" }],
    ["frameId 가 숫자", { ...doc, frameId: 4 }],
    ["모르는 frameId", { ...doc, frameId: "not-a-frame" }],
    ["components 에 null 이 낌", { ...doc, components: [null] }],
    ["components 에 배열이 낌", { ...doc, components: [[]] }],
    ["background 없음", { ...doc, background: undefined }],
    ["background 가 글자", { ...doc, background: "111827" }],
    ["background 가 배열", { ...doc, background: [] }],
    ["모르는 배경 종류", { ...doc, background: { type: "GRADIENT" } }],
  ])("%s → null", (_label, raw) => {
    expect(parseServerDocument(raw, "classic-4")).toBeNull();
  });

  it("배경색이 글자가 아니면 편집기 기본색으로 채운다", () => {
    const withColor = parseServerDocument(doc, "classic-4");
    const missing = parseServerDocument({ ...doc, backgroundColor: undefined }, "classic-4");
    const wrongType = parseServerDocument({ ...doc, backgroundColor: 0x111827 }, "classic-4");
    expect(withColor?.backgroundColor).toBe("111827");
    expect(typeof missing?.backgroundColor).toBe("string");
    expect(missing?.backgroundColor).not.toBe("111827");
    expect(wrongType?.backgroundColor).toBe(missing?.backgroundColor);
  });

  it.each([
    ["없음", undefined, [false, false, false, false]],
    ["배열이 아님", "1000", [false, false, false, false]],
    ["짧음", [true], [true, false, false, false]],
    ["길음", [true, true, true, true, true], [true, true, true, true]],
    ["true 가 아닌 참값", [1, "true", true, null], [false, false, true, false]],
  ])("누끼 목록이 %s 이면 4칸으로 맞춘다", (_label, cellCutouts, expected) => {
    expect(parseServerDocument({ ...doc, cellCutouts }, "classic-4")?.cellCutouts).toEqual(expected);
  });

  it.each([
    ["타원 칸", cells.map((c) => ({ ...c, shape: { type: "ELLIPSE" } })), true],
    ["3칸", cells.slice(0, 3), false],
    ["5칸", [...cells, cell], false],
    ["숫자 자리에 글자", [{ ...cell, x: "0" }, ...cells.slice(1)], false],
    ["shape 없음", [{ ...cell, shape: undefined }, ...cells.slice(1)], false],
    ["이미지 모양(MASK)", [{ ...cell, shape: { type: "MASK" } }, ...cells.slice(1)], false],
    ["칸이 null", [null, ...cells.slice(1)], false],
    ["배열이 아님", { 0: cell }, false],
  ])("자유 칸이 %s → 받는가: %s", (_label, value, accepted) => {
    const parsed = parseServerDocument({ ...doc, cells: value }, "classic-4");
    expect(parsed).not.toBeNull();
    expect(Object.hasOwn(parsed!, "cells")).toBe(accepted);
  });
});

describe("toServerDocument — 그림 배경에 싣는 것", () => {
  it.each([
    [{ type: "IMAGE" as const, key: "uploads/bg.png", url: "https://cdn/x" }, { type: "IMAGE", key: "uploads/bg.png" }],
    [{ type: "IMAGE" as const, key: "uploads/bg.png", opacity: 0 }, { type: "IMAGE", key: "uploads/bg.png", opacity: 0 }],
    [{ type: "IMAGE" as const, key: "uploads/bg.png", assetId: "", opacity: 0.4 }, { type: "IMAGE", key: "uploads/bg.png", opacity: 0.4 }],
  ])("%j → %j", (background, expected) => {
    const built = toServerDocument({ ...base, components: [], background });
    expect(built?.document.background).toEqual(expected);
    expect(built?.assetIds).toEqual([]);
  });

  it("key 가 없는 그림 배경(아직 안 올림)은 파일이 없어도 문서를 만들지 않는다", () => {
    expect(hasLocalImages({ ...base, components: [], background: { type: "IMAGE", url: "https://cdn/x" } })).toBe(true);
    expect(toServerDocument({ ...base, components: [], background: { type: "IMAGE", url: "https://cdn/x" } })).toBeNull();
  });

  it("누끼 목록은 복사해 싣는다(문서를 고쳐도 편집기 상태가 안 바뀐다)", () => {
    const cellCutouts = [true, false, false, false];
    const built = toServerDocument({ ...base, cellCutouts, components: [] })!;
    built.document.cellCutouts[0] = false;
    expect(cellCutouts[0]).toBe(true);
  });
});
