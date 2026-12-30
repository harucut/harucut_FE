import {
  ASSET_QUEUE_WAIT_LIMIT_MS,
  EDITOR_HISTORY_COALESCE_MS,
  EDITOR_HISTORY_LIMIT,
  useThemeEditorStore,
} from "@/lib/themeEditorStore";
import { textBakeSignature } from "@/lib/canvas/textBakeSignature";
import type { EditorComponent, ThemeExportJson } from "@/lib/types/themeEditor";

const mockUpload = jest.fn();
const mockRemoveImageBackground = jest.fn();

jest.mock("@/lib/assetUploadApi", () => ({
  uploadAsset: (...args: unknown[]) => mockUpload(...args),
}));

// jsdom 에는 캔버스가 없다. 굽기 결과는 PNG 하나로 흉내 낸다.
jest.mock("@/lib/canvas/textLayer", () => ({
  bakeTextLayerPng: async () => new Blob(["text"], { type: "image/png" }),
}));

// 실제 누끼 모델은 무겁고 브라우저 전용이라 테스트에서는 결과 파일만 흉내 낸다.
jest.mock("@/lib/backgroundRemoval", () => ({
  removeImageBackground: (...args: unknown[]) => mockRemoveImageBackground(...args),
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

describe("themeEditorStore 누끼 모드", () => {
  // 켜져 있으면 캔버스의 칸이 누르기를 가로채 레이어를 고를 수 없다. 끄는 곳이 단추뿐이라 다음 프레임까지 남았다.
  it("다른 프레임·저장본·초안을 열면 꺼진다", () => {
    const store = useThemeEditorStore.getState();
    const cutMode = () => useThemeEditorStore.getState().cutMode;
    store.setFrameId("classic-4");

    store.setCutMode(true);
    store.setFrameId("grid-4");
    expect(cutMode()).toBe(false);

    store.setCutMode(true);
    store.importJson({ frameId: "classic-4", components: [] });
    expect(cutMode()).toBe(false);

    store.setCutMode(true);
    store.hydrateDraft({
      ownerId: "o",
      frameId: "classic-4",
      backgroundColor: "abcdef",
      background: { type: "COLOR", value: "abcdef" },
      cellCutouts: [true, false, false, false],
      cells: null,
      components: [],
      savedAt: 1,
    });
    expect(cutMode()).toBe(false);
    expect(useThemeEditorStore.getState()).toMatchObject({ backgroundColor: "abcdef", cellCutouts: [true, false, false, false] });

    store.setCutMode(true);
    store.reset();
    expect(cutMode()).toBe(false);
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
 * `createFrame`/`updateFrame`. 뒷단이 실패하면 편집 화면은 그대로 남는데, 이때 배치된
 * 사진 레이어의 `source` 는 이미 blob 주소가 아니라 S3 key 다. 그 상태에서 누끼를 다시
 * 걸면 자산과 레이어의 연결이 끊겨, 화면은 원본 그대로이고 재시도 저장도 옛 key 를 보낸다.
 */
describe("themeEditorStore 업로드 뒤 누끼 재적용", () => {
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
    mockRemoveImageBackground.mockImplementation(
      async () => new File(["cut"], "photo-cutout.png", { type: "image/png" }),
    );

    useThemeEditorStore.getState().reset();
  });

  // 가짜 타이머를 쓰는 테스트가 도중에 죽으면 finally 가 안 돌아 다음 테스트까지
  // 가짜 타이머로 끌려간다(setTimeout 이 영영 안 울린다). 복구는 여기서 한다.
  afterEach(() => {
    jest.useRealTimers();
  });

  it("저장이 도중에 실패해 레이어가 key 로 바뀐 뒤에도 누끼 결과를 레이어에 반영한다", async () => {
    const assetId = await placePhoto();

    // 1차 저장: 자산 업로드까지는 성공. 이후 단계가 실패했다고 보고 화면을 유지한다.
    await useThemeEditorStore.getState().finalizeAssetsForSave();
    expect(layer().source).toBe("uploads/users/me/components/1-photo.png");

    const result = await useThemeEditorStore.getState().removePhotoBackground(assetId);
    expect(result.ok).toBe(true);

    // 레이어가 새 누끼 이미지를 가리켜야 한다.
    expect(layer().source).toBe("blob:photo-cutout.png");
    // 예전 renderUrl 을 남기면 캔버스·미리보기가 계속 누끼 전 원본을 그린다.
    expect(layer().renderUrl).toBeUndefined();

    // 재시도 저장은 누끼 파일을 새로 올리고 그 key 를 보내야 한다.
    await useThemeEditorStore.getState().finalizeAssetsForSave();
    expect(mockUpload).toHaveBeenLastCalledWith(
      expect.objectContaining({
        file: expect.objectContaining({ name: "photo-cutout.png" }),
      }),
    );
    expect(layer().source).toBe("uploads/users/me/components/2-photo-cutout.png");
  });

  it("누끼가 도는 동안 자산이 바뀌어도 결과 시점의 자산으로 레이어를 잇는다", async () => {
    const assetId = await placePhoto();

    // 누끼는 초 단위로 걸리고 그 사이 상태는 계속 움직인다. 여기서는 앞선 저장이
    // 자산을 올려 레이어 source 가 key 로 바뀐 상태를 흉내 낸다 — await 앞에서 찍어 둔
    // 스냅샷을 그대로 쓰면 previousKey 가 undefined 라 그 레이어를 못 찾는다.
    const uploadedKey = "uploads/users/me/components/9-photo.png";
    mockRemoveImageBackground.mockImplementationOnce(async () => {
      useThemeEditorStore.setState((s) => ({
        assets: {
          ...s.assets,
          photos: s.assets.photos.map((photo) =>
            photo.id === assetId ? { ...photo, s3Key: uploadedKey } : photo,
          ),
        },
        components: s.components.map((c) =>
          c.id === PHOTO_LAYER_ID
            ? {
                ...c,
                source: uploadedKey,
                renderUrl: `https://cdn.example.com/${uploadedKey}?sig=x`,
              }
            : c,
        ),
      }));
      return new File(["cut"], "photo-cutout.png", { type: "image/png" });
    });

    const result = await useThemeEditorStore.getState().removePhotoBackground(assetId);
    expect(result.ok).toBe(true);

    expect(layer().source).toBe("blob:photo-cutout.png");
    expect(layer().renderUrl).toBeUndefined();
  });

  /**
   * 저장 버튼은 누끼가 도는 동안에도 눌린다(`processingAssetId` 는 그 타일의 누끼
   * 버튼만 막는다). 겹치면 저장은 시작 시점의 `src` 로만 업로드 결과를 되돌려 붙이므로,
   * 그 사이 누끼가 만든 새 blob 은 key 로 바뀌지 않는다 — `exportJson()` 이 blob: 주소를
   * 그대로 실어 보내고 서버는 그것을 읽지 못한다.
   */
  it("누끼가 도는 중에 누른 저장은 누끼가 끝난 뒤 최신 자산을 올린다", async () => {
    const assetId = await placePhoto();

    let releaseCutout: () => void = () => {};
    const cutoutGate = new Promise<void>((resolve) => {
      releaseCutout = resolve;
    });
    mockRemoveImageBackground.mockImplementationOnce(async () => {
      await cutoutGate;
      return new File(["cut"], "photo-cutout.png", { type: "image/png" });
    });

    const cutting = useThemeEditorStore.getState().removePhotoBackground(assetId);
    // 누끼가 도는 중에 저장 버튼을 누른 상황.
    const saving = useThemeEditorStore.getState().finalizeAssetsForSave();

    await new Promise((resolve) => setTimeout(resolve, 0));
    // 저장이 먼저 누끼 전 원본을 올려 버리면 누끼 결과는 어디에도 붙지 못한다.
    expect(mockUpload).not.toHaveBeenCalled();

    releaseCutout();
    expect((await cutting).ok).toBe(true);
    await saving;

    // 올라간 것은 누끼 결과 하나뿐이고, 레이어도 그 key 를 가리켜야 한다.
    expect(mockUpload).toHaveBeenCalledTimes(1);
    expect(mockUpload).toHaveBeenCalledWith(
      expect.objectContaining({
        file: expect.objectContaining({ name: "photo-cutout.png" }),
      }),
    );
    expect(layer().source).toBe("uploads/users/me/components/1-photo-cutout.png");
    // 서버로 나가는 값에 blob: 이 남으면 저장이 400 으로 죽는다.
    expect(
      useThemeEditorStore.getState().exportJson()?.components[0].source,
    ).not.toMatch(/^blob:/);
  });

  /**
   * 줄을 세운 값으로 저장이 **영영 안 끝나는 것**을 받아들일 수는 없다. 누끼는 WASM 모델을
   * 받아 도는 일이라 멈출 수 있는데, 그때 저장 프로미스가 settle 하지 않으면 저장 모달을
   * 닫을 방법이 사라진다 — 원래 막으려던 race 보다 나쁘다. 상한을 넘기면 그 시점의 자산
   * 그대로 저장을 밀고 나가, 다시 누르면 되는 평범한 실패로 떨어뜨린다.
   */
  it("누끼가 끝나지 않아도 저장은 상한을 넘기면 진행된다", async () => {
    const assetId = await placePhoto();
    jest.useFakeTimers();

    // 아무도 resolve 하지 않는 누끼 — 멈춘 상태를 그대로 흉내 낸다.
    // (Once 로 두면 소비되지 않고 다음 테스트로 새어 나간다. 기본 구현은 beforeEach 가 되돌린다.)
    mockRemoveImageBackground.mockImplementation(() => new Promise<File>(() => {}));
    void useThemeEditorStore.getState().removePhotoBackground(assetId);

    let settled = false;
    const saving = useThemeEditorStore
      .getState()
      .finalizeAssetsForSave()
      .then(() => {
        settled = true;
      });

    // 상한 전에는 여전히 줄을 지킨다(누끼 결과를 기다린다).
    await jest.advanceTimersByTimeAsync(ASSET_QUEUE_WAIT_LIMIT_MS - 1);
    expect(settled).toBe(false);
    expect(mockUpload).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(1);
    await saving;

    // 핵심: 저장 프로미스가 끝났다. 그리고 누끼 전 원본으로라도 올라갔다.
    expect(settled).toBe(true);
    expect(mockUpload).toHaveBeenCalledTimes(1);
    expect(mockUpload).toHaveBeenCalledWith(
      expect.objectContaining({
        file: expect.objectContaining({ name: "photo.png" }),
      }),
    );
  });

  /**
   * 줄은 모듈 전역이라 편집 세션을 넘어 산다. 멈춘 누끼를 그대로 두면 에디터를 닫고
   * **다른 프레임**을 열어 누른 저장까지 붙잡혀, 상한 30초를 매번 기다리게 된다.
   * 리셋에서 줄을 새로 판다(테스트 간 오염도 여기서 끊긴다).
   */
  it("리셋하면 이전 세션의 멈춘 누끼가 다음 저장을 붙잡지 않는다", async () => {
    const assetId = await placePhoto();

    mockRemoveImageBackground.mockImplementation(() => new Promise<File>(() => {}));
    void useThemeEditorStore.getState().removePhotoBackground(assetId);

    // 누끼가 실제로 시작해 줄을 물고 있어야 "멈춘 작업"을 재현한 것이다.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mockRemoveImageBackground).toHaveBeenCalledTimes(1);

    // 에디터를 닫고 새 편집 세션을 시작한다.
    useThemeEditorStore.getState().reset();
    await placePhoto();

    // 상한(가짜 타이머 없이 30초)에 기대지 않고 곧바로 끝나야 한다 — 상한은 최후의 보루다.
    await useThemeEditorStore.getState().finalizeAssetsForSave();
    expect(mockUpload).toHaveBeenCalledTimes(1);
  });

  it("아직 올리지 않은 사진은 blob 주소로 연결하고 남의 레이어는 건드리지 않는다", async () => {
    const assetId = await placePhoto();
    useThemeEditorStore.setState((s) => ({
      components: [
        ...s.components,
        photoLayer("uploads/users/me/components/other.png", "photo-2"),
      ],
    }));

    const result = await useThemeEditorStore.getState().removePhotoBackground(assetId);
    expect(result.ok).toBe(true);

    expect(layer().source).toBe("blob:photo-cutout.png");
    expect(layer("photo-2").source).toBe("uploads/users/me/components/other.png");
    expect(mockUpload).not.toHaveBeenCalled();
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

  it.each([false, true])(
    "누끼 완료가 되돌리기 이력도 갱신한다 (업로드: %s)",
    async (uploaded) => {
      const assetId = await placePhoto();
      if (uploaded) await useThemeEditorStore.getState().finalizeAssetsForSave();
      mockRemoveImageBackground.mockImplementationOnce(async () => {
        useThemeEditorStore.getState().remove(PHOTO_LAYER_ID);
        return new File(["cut"], "photo-cutout.png", { type: "image/png" });
      });
      await useThemeEditorStore.getState().removePhotoBackground(assetId);
      useThemeEditorStore.getState().undo();
      expect(layer().source).toBe("blob:photo-cutout.png");
      expect(layer().renderUrl).toBeUndefined();
    },
  );

  it("누끼 중 원본을 삭제하면 완료 뒤 새 blob을 만들지 않는다", async () => {
    const assetId = await placePhoto();
    mockRemoveImageBackground.mockImplementationOnce(async () => {
      useThemeEditorStore.getState().remove(PHOTO_LAYER_ID);
      useThemeEditorStore.getState().removePhotoAsset(assetId);
      return new File(["cut"], "photo-cutout.png", { type: "image/png" });
    });
    const result = await useThemeEditorStore.getState().removePhotoBackground(assetId);
    expect(result).toEqual({ ok: false, reason: "NOT_FOUND" });
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(useThemeEditorStore.getState().assets.photos).toHaveLength(0);
  });

  it("이전 세션의 누끼 완료가 새 세션의 사진을 덮지 않는다", async () => {
    const assetId = await placePhoto();
    mockRemoveImageBackground.mockImplementationOnce(async () => {
      useThemeEditorStore.getState().reset();
      await placePhoto();
      return new File(["cut"], "photo-cutout.png", { type: "image/png" });
    });
    const result = await useThemeEditorStore.getState().removePhotoBackground(assetId);
    expect(result).toEqual({ ok: false, reason: "NOT_FOUND" });
    expect(layer().source).toBe("blob:photo.png");
    expect(URL.createObjectURL).toHaveBeenCalledTimes(2);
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
    mockRemoveImageBackground.mockImplementation(
      async () => new File(["cut"], "photo-cutout.png", { type: "image/png" }),
    );
    useThemeEditorStore.getState().reset();
    useThemeEditorStore.getState().setFrameId("classic-4");
  });

  it("올린 사진의 자산 id 를 레이어에 남기고, 누끼로 바꾸면 지운다", async () => {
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

    // 남기면 서버가 source 대신 그 자산(누끼 전 원본)을 저장한다.
    await useThemeEditorStore.getState().removePhotoBackground(asset.id);
    expect(useThemeEditorStore.getState().components[0].assetId).toBeUndefined();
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
    cellCutouts: [false, false, false, false],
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

// Codex 리뷰 #606 — 자동 저장이 올린 사진(source 가 key, 원본은 renderUrl)은 복원 뒤 사진 목록에서 빠져 누끼·다시 넣기를 못 썼다.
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
    cellCutouts: [false, false, false, false],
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
