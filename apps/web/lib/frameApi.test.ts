import { FRAME_LAYOUTS } from "@/constants/frameLayouts";
import { textBakeSignature } from "@/lib/canvas/textBakeSignature";
import type { RemoteFrame } from "@/lib/api-types";
import {
  frameIdFromFrameType,
  frameTypeFromFrameId,
  toCreateFrameRequest,
  toThemeExportJson,
} from "@/lib/frameApi";
import type { ThemeExportJson } from "@/lib/types/themeEditor";

function makeJson(frameId: ThemeExportJson["frameId"]): ThemeExportJson {
  return {
    frameId,
    components: [
      {
        id: "c-1",
        type: "TEXT",
        source: "Hello",
        x: 10,
        y: 20,
        width: 300,
        height: 120,
        scale: 1,
        rotation: 0,
        zIndex: 1,
        styleJson: { color: "#fff" },
      },
    ],
  };
}

function textComponent(
  id: string,
  source: string,
  zIndex: number,
): ThemeExportJson["components"][number] {
  return {
    id,
    type: "TEXT",
    source,
    x: 0,
    y: 0,
    width: 300,
    height: 120,
    scale: 1,
    rotation: 0,
    zIndex,
    styleJson: {},
  };
}

describe("frame api mapping", () => {
  it("maps canvas size and metadata from frame layout", () => {
    const json = makeJson("classic-4");
    const req = toCreateFrameRequest(json, {
      title: "t",
      description: "d",
      previewKey: "p",
    });

    expect(req.title).toBe("t");
    expect(req.description).toBe("d");
    expect(req.previewKey).toBe("p");
    expect(req.canvasWidth).toBe(FRAME_LAYOUTS["classic-4"].totalWidth);
    expect(req.canvasHeight).toBe(FRAME_LAYOUTS["classic-4"].totalHeight);
    expect(req.background).toEqual({ type: "COLOR", value: "000000" });
  });

  // 아래 셋은 전부 "저장은 되는데 그 프레임으로 찍으면 결과물이 하나도 안 나오던" 원인이다.
  // 서버는 컴포넌트 위치를 S3 key 로만 읽고(정적 경로·URL 은 400 GEN-002),
  // 글자는 구운 PNG(renderedKey) 없이는 그리지 못한다.
  it("칸별 누끼를 저장 요청에 싣는다 (4개일 때만)", () => {
    const json = makeJson("classic-4");
    const meta = { title: "t", description: "d", previewKey: "p" };

    expect(
      toCreateFrameRequest(
        { ...json, cellCutouts: [true, false, true, false] },
        meta,
      ).cellCutouts,
    ).toEqual([true, false, true, false]);

    // 개수가 어긋나면 서버가 거절하므로(minItems/maxItems 4) 아예 안 보낸다.
    expect(
      toCreateFrameRequest({ ...json, cellCutouts: [true] }, meta).cellCutouts,
    ).toBeUndefined();
    expect(toCreateFrameRequest(json, meta).cellCutouts).toBeUndefined();
  });

  it("글자의 renderedKey 를 싣고, 렌더 전용 주소는 보내지 않는다", () => {
    const json: ThemeExportJson = {
      frameId: "classic-4",
      components: [
        {
          id: "t-1",
          type: "TEXT",
          source: "안녕",
          renderedKey: "uploads/users/me/components/text-1.png",
          x: 0,
          y: 0,
          width: 100,
          height: 40,
          scale: 1,
          rotation: 0,
          zIndex: 1,
        },
        {
          id: "s-1",
          type: "STICKER",
          source: "uploads/users/me/components/heart.png",
          renderUrl: "https://cdn.example.com/signed/heart.png?sig=abc",
          x: 0,
          y: 0,
          width: 50,
          height: 50,
          scale: 1,
          rotation: 0,
          zIndex: 2,
        },
      ],
    };

    const req = toCreateFrameRequest(json, {
      title: "t",
      description: "d",
      previewKey: "p",
    });

    expect(req.components[0].renderedKey).toBe(
      "uploads/users/me/components/text-1.png",
    );
    expect(req.components[1].source).toBe(
      "uploads/users/me/components/heart.png",
    );
    // renderUrl 은 계약에 없는 값이라 실리면 안 된다.
    expect(req.components[1]).not.toHaveProperty("renderUrl");
  });

  // 서버는 components[].source 를 required + minLength 1(@NotBlank)로 받는다.
  // 편집 화면의 글자 입력에는 막는 것이 없어서, 글자를 지우면 source 가 "" 가 된다.
  // 그 레이어 하나 때문에 저장 전체가 400 GEN-003
  // (`components[0].source: must not be blank`)으로 죽던 자리다 — 로컬 백엔드로 실측.
  it("글자가 빈 TEXT 레이어는 저장 요청에서 뺀다", () => {
    const json: ThemeExportJson = {
      frameId: "classic-4",
      components: [
        textComponent("t-empty", "", 1),
        textComponent("t-space", "   ", 2),
        textComponent("t-ok", "안녕", 3),
      ],
    };

    const req = toCreateFrameRequest(json, {
      title: "t",
      description: "d",
      previewKey: "p",
    });

    expect(req.components.map((c) => c.id)).toEqual(["t-ok"]);
    expect(req.components[0].source).toBe("안녕");
  });

  it("서명 URL 로 저장돼 있던 옛 프레임도 key 로 되돌려 보낸다", () => {
    const json: ThemeExportJson = {
      frameId: "classic-4",
      components: [
        {
          id: "p-1",
          type: "PHOTO",
          source:
            "https://bucket.s3.ap-northeast-2.amazonaws.com/uploads/users/me/components/a.png?X-Amz-Signature=zz",
          x: 0,
          y: 0,
          width: 10,
          height: 10,
          scale: 1,
          rotation: 0,
          zIndex: 1,
        },
      ],
    };

    expect(
      toCreateFrameRequest(json, { title: "t", description: "d", previewKey: "p" })
        .components[0].source,
    ).toBe("uploads/users/me/components/a.png");
  });

  it("응답의 key 를 source 로, 서명 URL 은 렌더 전용으로 되돌린다", () => {
    const remoteFrame: RemoteFrame = {
      frameId: 1,
      title: "t",
      frameType: "CLASSIC",
      cellCutouts: [true, true, false, false],
      components: [
        {
          id: 9,
          type: "PHOTO",
          source: "https://cdn.example.com/signed/a.png?sig=1",
          key: "uploads/users/me/components/a.png",
          x: 0,
          y: 0,
          width: 10,
          height: 10,
          zIndex: 1,
        },
      ],
    };

    const theme = toThemeExportJson(remoteFrame);
    expect(theme.cellCutouts).toEqual([true, true, false, false]);
    // 스웨거: "수정 요청을 다시 만들 때 source 자리에 이 key 값을 넣는다."
    expect(theme.components[0].source).toBe(
      "uploads/users/me/components/a.png",
    );
    expect(theme.components[0].renderUrl).toBe(
      "https://cdn.example.com/signed/a.png?sig=1",
    );
  });

  it("maps each frame id to the swagger frame type", () => {
    expect(frameTypeFromFrameId("classic-4")).toBe("CLASSIC");
    expect(frameTypeFromFrameId("wide-4")).toBe("WIDE");
    expect(frameTypeFromFrameId("grid-4")).toBe("GRID");
    expect(frameTypeFromFrameId("polaroid-4")).toBe("POLAROID");
  });

  it("maps swagger frame types back to local frame ids", () => {
    expect(frameIdFromFrameType("CLASSIC")).toBe("classic-4");
    expect(frameIdFromFrameType("WIDE")).toBe("wide-4");
    expect(frameIdFromFrameType("GRID")).toBe("grid-4");
    expect(frameIdFromFrameType("POLAROID")).toBe("polaroid-4");
  });

  it("converts a remote frame response into theme editor json", () => {
    const remoteFrame: RemoteFrame = {
      frameId: 12,
      title: "saved",
      description: "saved desc",
      frameType: "GRID",
      background: { type: "COLOR", value: "ffffff" },
      components: [
        {
          id: 3,
          type: "TEXT",
          source: "hello",
          x: 1,
          y: 2,
          width: 3,
          height: 4,
          zIndex: 1,
          style: { color: "#fff" },
        },
      ],
    };

    expect(toThemeExportJson(remoteFrame)).toEqual({
      frameId: "grid-4",
      background: { type: "COLOR", value: "ffffff" },
      // 서버가 cellCutouts 를 안 줬으면 전부 꺼진 것으로 본다(스웨거의 생략 규칙).
      cellCutouts: [false, false, false, false],
      components: [
        {
          id: "3",
          type: "TEXT",
          source: "hello",
          x: 1,
          y: 2,
          width: 3,
          height: 4,
          scale: 1,
          rotation: 0,
          zIndex: 1,
          styleJson: { color: "#fff" },
        },
      ],
    });
  });

  it("preserves non-color remote backgrounds when mapping through the editor json", () => {
    const remoteFrame: RemoteFrame = {
      frameId: 34,
      title: "image-bg",
      frameType: "WIDE",
      background: {
        type: "IMAGE",
        key: "backgrounds/cover.png",
      },
      components: [],
    };

    const mapped = toThemeExportJson(remoteFrame);

    // 스웨거 ImageBackgroundAttributes는 opacity가 required라 비어 있으면 1로 채운다.
    expect(mapped.background).toEqual({
      type: "IMAGE",
      key: "backgrounds/cover.png",
      opacity: 1,
    });

    expect(
      toCreateFrameRequest(mapped, {
        title: "t",
        description: "d",
        previewKey: "p",
      }).background,
    ).toEqual({
      type: "IMAGE",
      key: "backgrounds/cover.png",
      opacity: 1,
    });
  });

  it("keeps an explicit background opacity instead of overwriting it with the default", () => {
    const remoteFrame: RemoteFrame = {
      frameId: 35,
      title: "image-bg-translucent",
      frameType: "WIDE",
      background: {
        type: "IMAGE",
        key: "backgrounds/cover.png",
        opacity: 0.4,
      },
      components: [],
    };

    const mapped = toThemeExportJson(remoteFrame);

    expect(mapped.background).toEqual({
      type: "IMAGE",
      key: "backgrounds/cover.png",
      opacity: 0.4,
    });

    expect(
      toCreateFrameRequest(mapped, {
        title: "t",
        description: "d",
        previewKey: "p",
      }).background,
    ).toEqual({
      type: "IMAGE",
      key: "backgrounds/cover.png",
      opacity: 0.4,
    });
  });
});

describe("잠금 왕복(F1-3)", () => {
  it("잠근 레이어는 저장 요청에 locked 를 싣고, 응답의 locked 를 편집기로 되돌린다", () => {
    const json = makeJson("classic-4");
    json.components[0] = { ...json.components[0], locked: true };
    const request = toCreateFrameRequest(json, { title: "t", description: "d", previewKey: "p" });
    expect(request.components[0]).toMatchObject({ locked: true });

    const back = toThemeExportJson({
      frameId: 1,
      title: "t",
      frameType: "CLASSIC",
      components: [{ ...request.components[0], id: 1, locked: true }],
    });
    expect(back.components[0].locked).toBe(true);
  });

  it("잠그지 않은 레이어는 locked 를 싣지 않는다(예전 서버 호환)", () => {
    const request = toCreateFrameRequest(makeJson("classic-4"), { title: "t", description: "d", previewKey: "p" });
    expect(request.components[0]).not.toHaveProperty("locked");
  });
});

describe("공통 자산 왕복(F1-6)", () => {
  const meta = { title: "t", description: "d", previewKey: "p" };

  it("사진·스티커는 assetId, 글자는 renderedAssetId, 배경은 assetId 를 싣는다", () => {
    const request = toCreateFrameRequest(
      {
        frameId: "classic-4",
        background: { type: "IMAGE", key: "uploads/bg.png", assetId: "AsBg" },
        components: [
          { id: "p", type: "PHOTO", source: "uploads/p.png", assetId: "AsP", x: 0, y: 0, width: 1, height: 1, scale: 1, rotation: 0, zIndex: 1 },
          {
            id: "t",
            type: "TEXT",
            source: "안녕",
            renderedKey: "uploads/t.png",
            renderedAssetId: "AsT",
            renderedFor: "signature",
            // 글자에 assetId 가 남아 있어도 보내지 않는다 — 서버는 TEXT 의 assetId 를 읽지 않는다.
            assetId: "AsWrong",
            x: 0, y: 0, width: 1, height: 1, scale: 1, rotation: 0, zIndex: 2,
          },
        ],
      },
      meta,
    );

    expect(request.background).toEqual({ type: "IMAGE", key: "uploads/bg.png", assetId: "AsBg", opacity: 1 });
    expect(request.components[0]).toMatchObject({ source: "uploads/p.png", assetId: "AsP" });
    expect(request.components[1]).toMatchObject({ renderedKey: "uploads/t.png", renderedAssetId: "AsT" });
    expect(request.components[1]).not.toHaveProperty("assetId");
    // 지문은 편집기 안에서만 쓴다.
    expect(request.components[1]).not.toHaveProperty("renderedFor");
  });

  it("저장본의 구운 글자는 지문과 함께 되돌려 다시 굽지 않게 한다", () => {
    const style = { fontFamily: "Pretendard", fontSize: 48, color: "#111111", textAlign: "center" };
    const back = toThemeExportJson({
      frameId: 1,
      title: "t",
      frameType: "CLASSIC",
      background: { type: "IMAGE", key: "uploads/bg.png", assetId: "AsBg", url: "https://s3/bg" },
      components: [
        { id: 1, type: "PHOTO", source: "https://s3/p", key: "uploads/p.png", assetId: "AsP", x: 0, y: 0, width: 1, height: 1 },
        { id: 2, type: "TEXT", source: "안녕", style, renderedKey: "uploads/t.png", renderedAssetId: "AsT", x: 0, y: 0, width: 400, height: 120 },
        { id: 3, type: "TEXT", source: "옛 글자", style, x: 0, y: 0, width: 400, height: 120 },
      ],
    });

    expect(back.background).toMatchObject({ assetId: "AsBg" });
    expect(back.components[0]).toMatchObject({ source: "uploads/p.png", assetId: "AsP" });
    expect(back.components[1]).toMatchObject({
      renderedKey: "uploads/t.png",
      renderedAssetId: "AsT",
      renderedFor: textBakeSignature({ source: "안녕", width: 400, height: 120, styleJson: style }),
    });
    // 예전 서버는 renderedKey 를 주지 않았다 — 그때는 저장할 때 다시 굽는다.
    expect(back.components[2]).not.toHaveProperty("renderedFor");
  });
});

/*
  배경 색이 서버로 나가는 꼴. `lib/frameApi.ts` 의 색 다듬기는 '#' 만 떼고 소문자로 바꾼다 — 3자리를 늘리거나
  잘못된 글자를 거르지 않는다(그 일은 `lib/hexColor.ts` 의 `toStoredHexColor` 가 한다). 그래도 저장 요청에는
  늘 6자리가 실린다: 운영에서 요청을 만드는 길은 편집기 스토어의 `exportJson()` 하나뿐이고, 스토어가 색을
  받는 모든 길(고르기 · 저장본 불러오기)에서 먼저 6자리로 맞추기 때문이다. 이 사실을 여기서 붙든다.
*/
describe("배경 색의 왕복", () => {
  const meta = { title: "t", description: "d", previewKey: "p" };
  const RAW = ["#FAFAF7", "fafaf7", "#ABC", "abc", "  #C8F135  ", "12", "#12345", "1234567", "zzzzzz", "#GG00FF", "", "#"];
  // 스토어는 다른 테스트 파일과 섞이지 않게 여기서만 불러온다.
  const store = () => (jest.requireActual("@/lib/themeEditorStore") as typeof import("@/lib/themeEditorStore")).useThemeEditorStore.getState();
  const { toStoredHexColor } = jest.requireActual("@/lib/hexColor") as typeof import("@/lib/hexColor");

  beforeEach(() => {
    store().reset();
    store().setFrameId("classic-4");
  });

  it.each(RAW)("색을 %p 로 골라도 저장 요청에는 '#' 없는 소문자 6자리가 실린다", (raw) => {
    store().setBackgroundColor(raw);

    const background = toCreateFrameRequest(store().exportJson()!, meta).background;
    expect(background).toEqual({ type: "COLOR", value: toStoredHexColor(raw) });
    expect((background as { value: string }).value).toMatch(/^[0-9a-f]{6}$/);
  });

  it.each(RAW)("서버가 %p 를 준 저장본을 열어 다시 저장해도 6자리가 실린다", (raw) => {
    const opened = toThemeExportJson({ frameId: 1, title: "t", frameType: "CLASSIC", background: { type: "COLOR", value: raw }, components: [] });
    store().importJson(opened);

    const background = toCreateFrameRequest(store().exportJson()!, meta).background;
    expect(background).toEqual({ type: "COLOR", value: toStoredHexColor(raw) });
    expect((background as { value: string }).value).toMatch(/^[0-9a-f]{6}$/);
  });

  // 응답 쪽은 서버 값을 믿는다 — '#' 과 대문자만 고치고, 자리수는 그대로 둔다. 그리는 쪽이 각자 다시 맞춘다.
  it.each([
    ["#FAFAF7", "fafaf7"],
    ["FAFAF7", "fafaf7"],
    ["#ABC", "abc"],
    ["", "000000"],
  ])("응답의 색 %p 은 %p 로 읽는다", (raw, expected) => {
    expect(toThemeExportJson({ frameId: 1, title: "t", frameType: "CLASSIC", background: { type: "COLOR", value: raw }, components: [] }).background).toEqual({
      type: "COLOR",
      value: expected,
    });
  });
});
