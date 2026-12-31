import {
  ASSET_QUEUE_WAIT_LIMIT_MS,
  EDITOR_HISTORY_COALESCE_MS,
  EDITOR_HISTORY_LIMIT,
  useThemeEditorStore,
} from "@/lib/themeEditorStore";
import { textBakeSignature } from "@/lib/canvas/textBakeSignature";
import type { EditorComponent, ThemeExportJson } from "@/lib/types/themeEditor";

const mockUpload = jest.fn();

jest.mock("@/lib/assetUploadApi", () => ({
  uploadAsset: (...args: unknown[]) => mockUpload(...args),
}));

// jsdom 에는 캔버스가 없다. 굽기 결과는 PNG 하나로 흉내 낸다.
jest.mock("@/lib/canvas/textLayer", () => ({
  bakeTextLayerPng: async () => new Blob(["text"], { type: "image/png" }),
}));

function makeJson(ids: string[]): ThemeExportJson {
  return {
    frameId: "classic-4",
    components: ids.map((id, index) => ({
      id,
      type: "TEXT",
      source: id,
      x: 10,
      y: 20,
      width: 300,
      height: 120,
      scale: 1,
      rotation: 0,
      zIndex: index + 1,
      styleJson: {},
    })),
  };
}

function ids() {
  return useThemeEditorStore.getState().components.map((c) => c.id);
}

describe("themeEditorStore 되돌리기·다시 하기", () => {
  const store = () => useThemeEditorStore.getState();

  beforeEach(() => {
    jest.useFakeTimers();
    store().reset();
    store().importJson(makeJson(["a", "b", "c"]));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  /** 묶음 판정 시간을 넘긴다 — 사람이 편집 사이에 손을 떼는 간격이다. */
  function pause() {
    jest.advanceTimersByTime(EDITOR_HISTORY_COALESCE_MS + 1);
  }

  // 되돌리기가 "이전 상태로 되돌리기"가 아니면 이름값을 못한다. 예전에는 지운 것을 배열
  // 끝에 붙여서, 중간 레이어가 항상 맨 위로 올라오며 합성 결과가 달라졌다.
  it("중간 레이어를 지웠다 되돌리면 원래 쌓임 순서로 돌아온다", () => {
    store().remove("b");
    expect(ids()).toEqual(["a", "c"]);

    store().undo();
    expect(ids()).toEqual(["a", "b", "c"]);
    expect(store().components.map((c) => c.zIndex)).toEqual([1, 2, 3]);
  });

  // 기획 F16 — 여러 번 이동·크기 변경·삭제·추가 뒤 왕복해 원상태로 돌아와야 한다.
  it("이동·크기·삭제·추가를 여러 번 한 뒤 끝까지 되돌리고 다시 하면 그대로 오간다", () => {
    const initial = store().components;

    store().updateComponent("a", { x: 400, y: 500 });
    pause();
    store().updateComponent("b", { width: 900, height: 300 });
    pause();
    store().remove("c");
    pause();
    store().addText({ text: "새 글자" });
    pause();
    store().moveLayerDown(ids()[ids().length - 1]);
    const edited = store().components;

    expect(store().past).toHaveLength(5);
    for (let i = 0; i < 5; i += 1) store().undo();
    expect(store().components).toEqual(initial);
    expect(store().past).toHaveLength(0);

    for (let i = 0; i < 5; i += 1) store().redo();
    expect(store().components).toEqual(edited);
    expect(store().future).toHaveLength(0);
  });

  it("되돌린 뒤 새로 편집하면 다시 하기 이력을 버린다", () => {
    store().remove("a");
    store().undo();
    expect(store().future).toHaveLength(1);

    store().toggleHidden("b");
    expect(store().future).toHaveLength(0);
    store().redo();
    expect(ids()).toEqual(["a", "b", "c"]);
  });

  // 투명도 슬라이더는 값이 바뀔 때마다 갱신된다. 하나하나 쌓이면 되돌리기를 수십 번 눌러야 한다.
  it("같은 레이어의 같은 속성을 연달아 바꾸면 한 단계로 묶는다", () => {
    store().updateComponent("a", { styleJson: { opacity: 0.9 } });
    store().updateComponent("a", { styleJson: { opacity: 0.7 } });
    store().updateComponent("a", { styleJson: { opacity: 0.5 } });
    expect(store().past).toHaveLength(1);

    pause();
    store().updateComponent("a", { styleJson: { opacity: 0.3 } });
    expect(store().past).toHaveLength(2);

    store().updateComponent("b", { styleJson: { opacity: 0.3 } });
    expect(store().past).toHaveLength(3);
  });

  it("이력은 상한까지만 남긴다", () => {
    for (let i = 0; i < EDITOR_HISTORY_LIMIT + 10; i += 1) {
      store().toggleHidden("a");
    }
    expect(store().past).toHaveLength(EDITOR_HISTORY_LIMIT);
  });

  it("되돌리면 사라진 레이어의 선택을 푼다", () => {
    store().addText({ text: "선택" });
    expect(store().activeId).not.toBeNull();

    store().undo();
    expect(store().activeId).toBeNull();
  });

  // 이력이 프레임을 넘어 살아 있으면, 다른 프레임에서 되돌리기를 눌렀을 때
  // 이전 프레임의 요소가 지금 프레임에 끼어들어 그대로 저장된다.
  it("다른 프레임을 열면 이력을 버린다", () => {
    store().remove("b");
    expect(store().past).toHaveLength(1);

    store().importJson(makeJson(["x", "y"]));
    expect(store().past).toHaveLength(0);

    store().undo();
    expect(ids()).toEqual(["x", "y"]);
  });
});

describe("themeEditorStore 잠금 저장·재열기(F1-3)", () => {
  it("불러온 잠금을 유지하고, 내보낼 때도 싣는다", () => {
    const json = makeJson(["a", "b"]);
    json.components[0] = { ...json.components[0], locked: true };
    useThemeEditorStore.getState().reset();
    useThemeEditorStore.getState().importJson(json);

    expect(useThemeEditorStore.getState().components.map((c) => c.locked)).toEqual([true, false]);
    const exported = useThemeEditorStore.getState().exportJson()!;
    expect(exported.components[0].locked).toBe(true);
    expect(exported.components[1]).not.toHaveProperty("locked");
  });
});

describe("themeEditorStore 이동(nudge)", () => {
  const store = () => useThemeEditorStore.getState();

  beforeEach(() => {
    store().reset();
    store().importJson(makeJson(["a"]));
  });

  it("고른 거리만큼 움직이고, 연달아 누른 이동은 되돌리기 한 단계다", () => {
    store().nudge("a", 10, 0);
    store().nudge("a", 0, -10);
    expect(store().components[0]).toMatchObject({ x: 20, y: 10 });
    expect(store().past).toHaveLength(1);

    store().undo();
    expect(store().components[0]).toMatchObject({ x: 10, y: 20 });
  });

  it("잠긴 레이어는 움직이지 않는다", () => {
    store().toggleLocked("a");
    const before = store().past.length;
    store().nudge("a", 10, 10);
    expect(store().components[0]).toMatchObject({ x: 10, y: 20 });
    expect(store().past).toHaveLength(before);
  });
});

describe("themeEditorStore 되돌리기와 배경 이미지", () => {
  const store = () => useThemeEditorStore.getState();
  let seq = 0;

  beforeEach(() => {
    seq = 0;
    URL.createObjectURL = jest.fn(() => `blob:bg-${(seq += 1)}`);
    URL.revokeObjectURL = jest.fn();
    store().reset();
    store().setFrameId("classic-4");
  });

  // 배경을 바꿀 때 이전 blob 주소는 해제된다. 되돌릴 때 그 죽은 주소를 다시 쓰면 빈 배경이 된다.
  it("이전 배경 이미지로 되돌리면 파일로 주소를 다시 만든다", () => {
    const first = new File(["a"], "a.png", { type: "image/png" });
    const second = new File(["b"], "b.png", { type: "image/png" });
    store().setBackgroundImage(first);
    store().setBackgroundImage(second);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:bg-1");

    store().undo();
    const background = store().background;
    expect(background.type).toBe("IMAGE");
    expect(background.type === "IMAGE" && background.url).toBe("blob:bg-3");
    expect(store().pendingBackgroundFile).toBe(first);
  });

  it("배경과 무관한 되돌리기는 배경 주소를 새로 만들지 않는다", () => {
    store().setBackgroundImage(new File(["a"], "a.png", { type: "image/png" }));
    store().addText({ text: "글자" });

    store().undo();
    const background = store().background;
    expect(background.type === "IMAGE" && background.url).toBe("blob:bg-1");
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  });
});

/**
 * 저장은 두 단계다 — 자산 업로드(`finalizeAssetsForSave`) 뒤에 미리보기 업로드와
 * `createFrame`/`updateFrame`. 자동 저장도 같은 사진을 올리므로(`uploadLocalImagesForDraft`) 둘이 겹칠 수 있다.
 */
describe("themeEditorStore 사진 업로드와 저장", () => {
  const PHOTO_LAYER_ID = "photo-1";

  function photoLayer(source: string, id = PHOTO_LAYER_ID): EditorComponent {
    return {
      id,
      type: "PHOTO",
      source,
      x: 100,
      y: 100,
      width: 700,
      height: 500,
      scale: 1,
      rotation: 0,
      zIndex: 1,
      styleJson: { opacity: 1 },
      locked: false,
      hidden: false,
    };
  }

  function layer(id = PHOTO_LAYER_ID) {
    return useThemeEditorStore
      .getState()
      .components.find((c) => c.id === id) as EditorComponent;
  }

  // 사진 한 장을 올리고 캔버스에 배치한 상태를 만든다. 배치는 setState 로 대신한다 —
  // addComponentFromAsset 은 실제 이미지 로딩(Image)을 기다려 jsdom 에서 끝나지 않는다.
  async function placePhoto() {
    const store = useThemeEditorStore.getState();
    store.setFrameId("classic-4");
    await store.addPhotoAssets([new File(["raw"], "photo.png", { type: "image/png" })]);

    const asset = useThemeEditorStore.getState().assets.photos[0];
    useThemeEditorStore.setState({ components: [photoLayer(asset.src)] });
    return asset.id;
  }

  beforeEach(() => {
    jest.clearAllMocks();

    URL.createObjectURL = jest.fn(
      (blob: Blob) => `blob:${(blob as File).name}`,
    ) as typeof URL.createObjectURL;
    URL.revokeObjectURL = jest.fn();

    let counter = 0;
    mockUpload.mockImplementation(async ({ file }: { file: File }) => {
      counter += 1;
      const key = `uploads/users/me/components/${counter}-${file.name}`;
      return { key, assetId: `As${counter}` };
    });

    useThemeEditorStore.getState().reset();
  });

  // 가짜 타이머를 쓰는 테스트가 도중에 죽으면 finally 가 안 돌아 다음 테스트까지
  // 가짜 타이머로 끌려간다(setTimeout 이 영영 안 울린다). 복구는 여기서 한다.
  afterEach(() => {
    jest.useRealTimers();
  });

  it("자동 저장이 사진을 올리는 중에 누른 저장은 기다렸다가 같은 사진을 다시 올리지 않는다", async () => {
    await placePhoto();

    let releaseUpload: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      releaseUpload = resolve;
    });
    mockUpload.mockImplementationOnce(async () => {
      await gate;
      return { key: "uploads/users/me/components/draft-photo.png", assetId: "AsDraft" };
    });

    const drafting = useThemeEditorStore.getState().uploadLocalImagesForDraft();
    const saving = useThemeEditorStore.getState().finalizeAssetsForSave();

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mockUpload).toHaveBeenCalledTimes(1);

    releaseUpload();
    await Promise.all([drafting, saving]);

    expect(mockUpload).toHaveBeenCalledTimes(1);
    // 서버로 나가는 값에 blob: 이 남으면 저장이 400 으로 죽는다.
    expect(useThemeEditorStore.getState().exportJson()?.components[0].source).toBe(
      "uploads/users/me/components/draft-photo.png",
    );
  });

  // 앞선 업로드가 멈췄다고 저장이 영영 안 끝나면 저장 모달을 닫을 방법이 없다.
  it("앞선 업로드가 끝나지 않아도 저장은 상한을 넘기면 진행된다", async () => {
    await placePhoto();
    jest.useFakeTimers();

    mockUpload.mockImplementationOnce(() => new Promise(() => {}));
    void useThemeEditorStore.getState().uploadLocalImagesForDraft();

    let settled = false;
    const saving = useThemeEditorStore
      .getState()
      .finalizeAssetsForSave()
      .then(() => {
        settled = true;
      });

    await jest.advanceTimersByTimeAsync(ASSET_QUEUE_WAIT_LIMIT_MS - 1);
    expect(settled).toBe(false);
    expect(mockUpload).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(1);
    await saving;

    expect(settled).toBe(true);
    expect(mockUpload).toHaveBeenCalledTimes(2);
    expect(layer().source).toMatch(/^uploads\//);
  });

  // 줄은 모듈 전역이라 편집 세션을 넘어 산다. 리셋에서 새로 파지 않으면 다른 프레임의 저장까지 상한만큼 붙잡힌다.
  it("리셋하면 이전 세션의 멈춘 업로드가 다음 저장을 붙잡지 않는다", async () => {
    await placePhoto();

    mockUpload.mockImplementationOnce(() => new Promise(() => {}));
    void useThemeEditorStore.getState().uploadLocalImagesForDraft();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mockUpload).toHaveBeenCalledTimes(1);

    useThemeEditorStore.getState().reset();
    await placePhoto();

    await useThemeEditorStore.getState().finalizeAssetsForSave();
    expect(mockUpload).toHaveBeenCalledTimes(2);
  });

  /*
    ── 회귀: 숨긴 층은 올리지 않는다 ──

    `exportJson()` 은 `hidden` 인 컴포넌트를 저장 요청에서 뺀다. 그런데 자산 정리는 그
    판정을 안 해서, 숨긴 스티커도 저장할 때마다 S3 로 올라갔다. 올라간 key 는 요청에
    실리지 않으니 아무도 안 쓰는 고아 객체로 남고, 프론트에는 지울 방법이 없다.

    더 나쁜 것은 실패 쪽이다 — 숨긴 스티커 하나를 못 받아 오면 이 단계에서 예외가 나서,
    그 스티커가 저장 대상이 **아닌데도** 프레임 저장 전체가 막힌다.
  */
  describe("숨긴 층과 자산 정리", () => {
    /** 캔버스에 스티커 한 장을 올린 상태. `hidden` 은 부르는 쪽이 정한다. */
    function placeSticker(hidden: boolean): EditorComponent {
      return {
        id: "sticker-1",
        type: "STICKER",
        source: "/stickers/heart.png",
        x: 10,
        y: 10,
        width: 100,
        height: 100,
        scale: 1,
        rotation: 0,
        zIndex: 1,
        styleJson: {},
        locked: false,
        hidden,
      };
    }

    it("숨긴 스티커는 S3 에 올리지 않는다", async () => {
      const fetchSpy = jest.fn();
      global.fetch = fetchSpy as unknown as typeof fetch;
      useThemeEditorStore.getState().setFrameId("classic-4");
      useThemeEditorStore.setState({ components: [placeSticker(true)] });

      await useThemeEditorStore.getState().finalizeAssetsForSave();

      // 고치기 전에는 여기서 정적 경로를 받아다 그대로 올렸다.
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(mockUpload).not.toHaveBeenCalled();
    });

    /*
      반대쪽 못 — 보이는 스티커는 그대로 올린다. 위 테스트만 있으면 "전부 안 올린다"로
      고쳐도 통과한다.
    */
    it("보이는 스티커는 그대로 올린다", async () => {
      global.fetch = jest.fn(async () => ({
        ok: true,
        blob: async () => new Blob(["png"], { type: "image/png" }),
      })) as unknown as typeof fetch;
      useThemeEditorStore.getState().setFrameId("classic-4");
      useThemeEditorStore.setState({ components: [placeSticker(false)] });

      await useThemeEditorStore.getState().finalizeAssetsForSave();

      expect(mockUpload).toHaveBeenCalledTimes(1);
    });

    /*
      숨긴 스티커를 **못 받아 와도** 저장이 막히지 않는다. 예전에는 이 fetch 하나가
      던지면서, 저장 대상이 아닌 층 때문에 프레임 저장 전체가 실패했다.
    */
    it("숨긴 스티커를 못 받아 와도 저장이 막히지 않는다", async () => {
      global.fetch = jest.fn(async () => ({
        ok: false,
        status: 404,
      })) as unknown as typeof fetch;
      useThemeEditorStore.getState().setFrameId("classic-4");
      useThemeEditorStore.setState({
        components: [placeSticker(true)],
      });

      await expect(
        useThemeEditorStore.getState().finalizeAssetsForSave(),
      ).resolves.not.toThrow();
    });
  });
  it("업로드 key로 바뀌어도 사용 중인 사진 원본은 삭제하지 않는다", async () => {
    const assetId = await placePhoto();
    await useThemeEditorStore.getState().finalizeAssetsForSave();
    expect(layer().source).toMatch(/^uploads\//);
    expect(useThemeEditorStore.getState().removePhotoAsset(assetId)).toEqual({
      ok: false,
      reason: "IN_USE",
    });
    expect(useThemeEditorStore.getState().assets.photos).toHaveLength(1);
  });

  it("업로드 key로 연결된 되돌리기 이력도 원본 삭제 때 비운다", async () => {
    const assetId = await placePhoto();
    await useThemeEditorStore.getState().finalizeAssetsForSave();
    useThemeEditorStore.getState().remove(PHOTO_LAYER_ID);
    expect(useThemeEditorStore.getState().removePhotoAsset(assetId).ok).toBe(true);
    expect(useThemeEditorStore.getState().past).toHaveLength(0);
    useThemeEditorStore.getState().undo();
    expect(useThemeEditorStore.getState().components).toHaveLength(0);
  });

});

describe("themeEditorStore 공통 자산 업로드", () => {
  const TEXT_STYLE = { fontFamily: "Pretendard", fontSize: 48, color: "#111111", textAlign: "center" as const };

  function textLayer(source: string, extra: Partial<EditorComponent> = {}): EditorComponent {
    return {
      id: "text-1",
      type: "TEXT",
      source,
      x: 100,
      y: 100,
      width: 400,
      height: 120,
      scale: 1,
      rotation: 0,
      zIndex: 1,
      styleJson: TEXT_STYLE,
      locked: false,
      hidden: false,
      ...extra,
    } as EditorComponent;
  }

  function text() {
    return useThemeEditorStore.getState().components.find((c) => c.id === "text-1") as EditorComponent;
  }

  beforeEach(() => {
    jest.clearAllMocks();
    URL.createObjectURL = jest.fn((blob: Blob) => `blob:${(blob as File).name}`) as typeof URL.createObjectURL;
    URL.revokeObjectURL = jest.fn();
    let counter = 0;
    mockUpload.mockImplementation(async ({ file }: { file: File }) => {
      counter += 1;
      return { key: `uploads/users/me/components/${counter}-${file.name}`, assetId: `As${counter}` };
    });
    useThemeEditorStore.getState().reset();
    useThemeEditorStore.getState().setFrameId("classic-4");
  });

  it("올린 사진의 자산 id 를 레이어에 남긴다", async () => {
    const store = useThemeEditorStore.getState();
    await store.addPhotoAssets([new File(["raw"], "photo.png", { type: "image/png" })]);
    const asset = useThemeEditorStore.getState().assets.photos[0];
    useThemeEditorStore.setState({
      components: [{ ...textLayer(""), id: "photo-1", type: "PHOTO", source: asset.src, styleJson: { opacity: 1 } } as EditorComponent],
    });

    await useThemeEditorStore.getState().finalizeAssetsForSave();
    expect(mockUpload).toHaveBeenCalledWith(expect.objectContaining({ purpose: "FRAME_ASSET" }));
    expect(useThemeEditorStore.getState().exportJson()?.components[0]).toEqual(
      expect.objectContaining({ source: "uploads/users/me/components/1-photo.png", assetId: "As1" }),
    );
  });

  it("글자는 TEXT_RENDER 자산으로 굽고, 바뀌지 않았으면 다시 굽지 않는다", async () => {
    useThemeEditorStore.setState({ components: [textLayer("안녕")] });

    await useThemeEditorStore.getState().finalizeAssetsForSave();
    expect(mockUpload).toHaveBeenCalledTimes(1);
    expect(mockUpload).toHaveBeenCalledWith(expect.objectContaining({ purpose: "TEXT_RENDER" }));
    expect(text()).toEqual(
      expect.objectContaining({ renderedKey: "uploads/users/me/components/1-text-text-1.png", renderedAssetId: "As1" }),
    );

    // 저장이 뒤에서 실패해 다시 누른 경우 — 같은 글자를 또 올리지 않는다.
    await useThemeEditorStore.getState().finalizeAssetsForSave();
    expect(mockUpload).toHaveBeenCalledTimes(1);

    useThemeEditorStore.setState({ components: [{ ...text(), source: "반가워" }] });
    await useThemeEditorStore.getState().finalizeAssetsForSave();
    expect(mockUpload).toHaveBeenCalledTimes(2);
    expect(text().renderedAssetId).toBe("As2");
  });

  it("저장본의 구운 글자는 지문이 맞으면 그대로 쓴다", async () => {
    // frameApi.toThemeExportJson 이 남기는 모양과 같다.
    const saved = textLayer("안녕");
    useThemeEditorStore.setState({
      components: [
        {
          ...saved,
          renderedKey: "uploads/users/me/components/saved.png",
          renderedAssetId: "AsSaved",
          renderedFor: textBakeSignature({ ...saved, styleJson: TEXT_STYLE }),
        },
      ],
    });

    await useThemeEditorStore.getState().finalizeAssetsForSave();
    expect(mockUpload).not.toHaveBeenCalled();
    expect(useThemeEditorStore.getState().exportJson()?.components[0]).toEqual(
      expect.objectContaining({ renderedKey: "uploads/users/me/components/saved.png", renderedAssetId: "AsSaved" }),
    );
  });
});

// Codex 리뷰(#528): 서버 초안 복원이 숨긴 레이어를 모두 보이게 풀었다.
describe("hydrateDraft 의 숨김", () => {
  const hiddenLayer = {
    id: "s1",
    type: "STICKER" as const,
    source: "/stickers/sticker-001.png",
    x: 0, y: 0, width: 10, height: 10, scale: 1, rotation: 0, zIndex: 1,
    hidden: true,
  };
  const draft = {
    ownerId: "u",
    frameId: "classic-4" as const,
    backgroundColor: "111827",
    background: { type: "COLOR" as const, value: "111827" },
    components: [hiddenLayer],
    savedAt: 1,
  };

  it("서버 초안은 숨김을 지킨다", () => {
    useThemeEditorStore.getState().hydrateDraft(draft, { preserveHidden: true });
    expect(useThemeEditorStore.getState().components[0].hidden).toBe(true);
  });

  it("로컬 초안은 예전처럼 숨김을 푼다", () => {
    useThemeEditorStore.getState().hydrateDraft(draft);
    expect(useThemeEditorStore.getState().components[0].hidden).toBe(false);
  });
});

// Codex 리뷰 #606 — 자동 저장이 올린 사진(source 가 key, 원본은 renderUrl)은 복원 뒤 사진 목록에서 빠져 다시 넣기를 못 썼다.
describe("hydrateDraft 의 사진 목록", () => {
  const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
  const photo = (source: string, renderUrl?: string) => ({
    id: "p1",
    type: "PHOTO" as const,
    source,
    ...(renderUrl ? { renderUrl } : {}),
    x: 0, y: 0, width: 10, height: 10, scale: 1, rotation: 0, zIndex: 1,
  });
  const draftWith = (components: ReturnType<typeof photo>[]) => ({
    ownerId: "u",
    frameId: "classic-4" as const,
    backgroundColor: "111827",
    background: { type: "COLOR" as const, value: "111827" },
    components,
    savedAt: 1,
  });

  it("아직 안 올린 사진은 예전처럼 원본으로 되살린다", () => {
    useThemeEditorStore.getState().hydrateDraft(draftWith([photo(PNG)]));
    const [asset] = useThemeEditorStore.getState().assets.photos;
    expect(asset).toMatchObject({ src: PNG });
    expect(asset.s3Key).toBeUndefined();
  });

  it("자동 저장이 올린 사진도 원본으로 되살리고 올린 key 를 잇는다", () => {
    useThemeEditorStore.getState().hydrateDraft(draftWith([photo("uploads/users/u1/a.png", PNG)]));
    const photos = useThemeEditorStore.getState().assets.photos;
    expect(photos).toHaveLength(1);
    expect(photos[0]).toMatchObject({ src: PNG, s3Key: "uploads/users/u1/a.png" });
    expect(photos[0].file).toBeInstanceOf(File);
  });
});
