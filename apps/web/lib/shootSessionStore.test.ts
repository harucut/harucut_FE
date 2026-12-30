/**
 * 프레임 **내용 지문**이 「합성 결과를 바꾸는 것」만 보는지 지킨다.
 *
 * 이 지문 하나로 두 가지가 갈린다(docs/backend-contract.md D-4):
 *  - 너무 둔하면 — 프레임을 고쳤는데 옛 멱등키가 나가 서버가 **수정 전 그림을 재생한다**
 *  - 너무 예민하면 — 그림이 그대로인데 새 키가 나가 같은 네컷이 **보관함에 두 벌** 남는다
 *
 * 그래서 「달라졌다/같다」 양쪽을 다 지킨다.
 */
import { buildFrameContentKey, useShootSession } from "@/lib/shootSessionStore";
import type { ThemeExportJson } from "@/lib/types/themeEditor";
import type { GeneratedFourcutAsset } from "@/lib/fourcutOutput";

// 멱등키가 **언제 새로 잡히는지**를 보려면 상수여서는 안 된다.
// (jest.mock 은 호이스팅되므로 변수명이 mock 으로 시작해야 참조할 수 있다.)
let mockIdempotencyKeySeq = 0;
jest.mock("@/lib/composeApi", () => ({
  newIdempotencyKey: () => `web-key-${++mockIdempotencyKeySeq}`,
}));

/*
  꾸민 프레임 한 벌. `buildFrameContentKey` 가 실제로 읽는 필드를 갖춰 둔다 —
  `renderUrl` 은 조회할 때마다 달라지는 서명 URL 이라 지문에 들어가면 안 된다.
*/
const DECORATED_THEME: ThemeExportJson = {
  frameId: "classic-4",
  background: { type: "COLOR", value: "#ffffff" },
  cellCutouts: [false, false, false, false],
  components: [
    {
      id: "sticker-1",
      type: "STICKER",
      source: "uploads/users/1/heart.png",
      renderUrl: "https://s3.example.com/heart.png?sig=first",
      x: 10,
      y: 20,
      width: 100,
      height: 100,
      scale: 1,
      rotation: 0,
      zIndex: 1,
      styleJson: {},
    },
  ],
};

/** 사용자가 배경색을 고친 같은 프레임. id 는 그대로다(수정은 같은 id 로 가는 PUT 이다). */
const EDITED_THEME: ThemeExportJson = {
  ...DECORATED_THEME,
  background: { type: "COLOR", value: "#1ed760" },
};

/** 내용은 그대로인데 조회 서명만 새로 받은 같은 프레임. */
const RESIGNED_THEME: ThemeExportJson = {
  ...DECORATED_THEME,
  components: DECORATED_THEME.components.map((component) => ({
    ...component,
    renderUrl: "https://s3.example.com/heart.png?sig=second",
  })),
};

function component(
  overrides: Partial<ThemeExportJson["components"][number]> = {},
): ThemeExportJson["components"][number] {
  return {
    type: "IMAGE",
    source: "uploads/sticker.png",
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    scale: 1,
    rotation: 0,
    zIndex: 1,
    ...overrides,
  } as ThemeExportJson["components"][number];
}

function theme(components: ThemeExportJson["components"]): ThemeExportJson {
  return {
    frameId: "classic-4",
    background: { type: "COLOR", value: "111827" },
    cellCutouts: [false, false, false, false],
    components,
  } as ThemeExportJson;
}

describe("buildFrameContentKey", () => {
  it("프레임을 아직 못 읽었으면 null 이다", () => {
    expect(buildFrameContentKey(null)).toBeNull();
    expect(buildFrameContentKey(undefined)).toBeNull();
  });

  /*
    글자를 지운 TEXT 는 `toCreateFrameRequest` 가 요청에서 뺀다(`source` 가 @NotBlank).
    서버가 그리는 그림에 없는 레이어이므로 지문에도 없어야 한다.
  */
  it("저장 요청에서 빠지는 빈 TEXT 는 지문에 넣지 않는다", () => {
    const withBlank = theme([
      component({ zIndex: 1 }),
      component({ type: "TEXT", source: "   ", zIndex: 2 }),
    ]);
    const without = theme([component({ zIndex: 1 })]);

    expect(buildFrameContentKey(withBlank)).toBe(buildFrameContentKey(without));
  });

  /*
    편집기의 `normalizeZ` 는 빈 레이어까지 세어 1,2,3… 을 다시 매긴다. 그래서 빈 TEXT 를
    스티커 사이에서 옮기기만 해도 살아남은 레이어의 번호가 밀린다. 그림에 나타나는 것은
    **상대 순서**뿐이므로 지문은 같아야 한다.
  */
  it("빈 TEXT 를 사이에서 옮겨 번호만 밀려도 지문은 같다", () => {
    // 빈 레이어가 맨 앞 → 살아남은 둘의 zIndex 는 2,3
    const blankFirst = theme([
      component({ type: "TEXT", source: "", zIndex: 1 }),
      component({ source: "uploads/a.png", zIndex: 2 }),
      component({ source: "uploads/b.png", zIndex: 3 }),
    ]);
    // 빈 레이어가 맨 뒤 → 살아남은 둘의 zIndex 는 1,2
    const blankLast = theme([
      component({ source: "uploads/a.png", zIndex: 1 }),
      component({ source: "uploads/b.png", zIndex: 2 }),
      component({ type: "TEXT", source: "", zIndex: 3 }),
    ]);

    expect(buildFrameContentKey(blankFirst)).toBe(buildFrameContentKey(blankLast));
  });

  /*
    레이어 순서를 쥔 것은 `zIndex` 다 — 그리는 쪽이 둘 다 `zIndex` 로 정렬한다
    (`canvas/renderThemePreview.ts`, `theme/editor/canvas/CanvasStage.tsx`).
    그래서 서버가 같은 컴포넌트를 다른 배열 순서로 돌려줘도 그림은 같다.
  */
  it("배열 순서만 다르고 zIndex 가 같으면 지문도 같다", () => {
    const ascending = theme([
      component({ source: "uploads/a.png", zIndex: 1 }),
      component({ source: "uploads/b.png", zIndex: 2 }),
    ]);
    const reversed = theme([
      component({ source: "uploads/b.png", zIndex: 2 }),
      component({ source: "uploads/a.png", zIndex: 1 }),
    ]);

    expect(buildFrameContentKey(ascending)).toBe(buildFrameContentKey(reversed));
  });

  /* 반대쪽: 보이는 레이어의 겹치는 차례가 바뀌면 그림이 달라진다. */
  it("보이는 레이어의 순서가 바뀌면 지문도 달라진다", () => {
    const aOnTop = theme([
      component({ source: "uploads/a.png", zIndex: 2 }),
      component({ source: "uploads/b.png", zIndex: 1 }),
    ]);
    const bOnTop = theme([
      component({ source: "uploads/a.png", zIndex: 1 }),
      component({ source: "uploads/b.png", zIndex: 2 }),
    ]);

    expect(buildFrameContentKey(aOnTop)).not.toBe(buildFrameContentKey(bOnTop));
  });

  /*
    렌더 전용 주소는 조회할 때마다 다시 서명된다. 지문에 넣으면 내용이 그대로인데도
    매번 새 키가 나가 같은 네컷이 두 벌 남는다.
  */
  it("다시 서명된 렌더 주소로는 지문이 달라지지 않는다", () => {
    const first = theme([component({ renderUrl: "https://s3/a?sig=1" })]);
    const second = theme([component({ renderUrl: "https://s3/a?sig=2" })]);

    expect(buildFrameContentKey(first)).toBe(buildFrameContentKey(second));
  });

  it("배경색이 바뀌면 지문도 달라진다", () => {
    const dark = theme([]);
    const green = {
      ...theme([]),
      background: { type: "COLOR" as const, value: "1ED760" },
    };

    expect(buildFrameContentKey(dark)).not.toBe(buildFrameContentKey(green));
  });

  it("배경·스티커·누끼를 고치면 지문이 달라진다", () => {
    const base = buildFrameContentKey(DECORATED_THEME);

    expect(buildFrameContentKey(EDITED_THEME)).not.toBe(base);
    expect(
      buildFrameContentKey({
        ...DECORATED_THEME,
        cellCutouts: [true, false, false, false],
      }),
    ).not.toBe(base);
    expect(
      buildFrameContentKey({
        ...DECORATED_THEME,
        components: DECORATED_THEME.components.map((component) => ({
          ...component,
          x: component.x + 5,
        })),
      }),
    ).not.toBe(base);
  });

  it("styleJson 의 키 순서는 지문을 흔들지 않는다", () => {
    const withOrder = (styleJson: Record<string, unknown>) =>
      buildFrameContentKey({
        ...DECORATED_THEME,
        components: DECORATED_THEME.components.map((component) => ({
          ...component,
          styleJson,
        })),
      });

    expect(withOrder({ opacity: 0.5, rotationDeg: 3 })).toBe(
      withOrder({ rotationDeg: 3, opacity: 0.5 }),
    );
  });
});

/*
  합성 멱등키의 규칙(소유자: 이 스토어). 결과 화면 시험(app/create/result/page.test.tsx)은 「키를 세션이
  들고 있다」를 화면으로 보고, **입력이 바뀌면 키를 새로 잡는다**는 반대쪽 안전장치는 여기서 본다.
  옛 키를 그대로 다시 보내면 서버가 예전 작업을 재생해서, 새 사진을 골라도 예전 그림이 나온다.
*/
describe("useShootSession.ensureComposeIdempotencyKey", () => {
  beforeEach(() => {
    mockIdempotencyKeySeq = 0;
    useShootSession.getState().reset();
  });

  it("같은 입력이면 같은 키, 입력이 바뀌면 새 키를 준다", () => {
    const ensure = useShootSession.getState().ensureComposeIdempotencyKey;

    expect(ensure("shot-a")).toBe("web-key-1");
    expect(ensure("shot-a")).toBe("web-key-1");
    expect(ensure("shot-b")).toBe("web-key-2");
  });

  it("세션을 초기화하면 다음 촬영은 새 키로 간다", () => {
    const ensure = useShootSession.getState().ensureComposeIdempotencyKey;

    expect(ensure("shot-a")).toBe("web-key-1");
    useShootSession.getState().reset();
    expect(ensure("shot-a")).toBe("web-key-2");
  });

  /*
    ── 프레임 **내용** 축 ──

    `generationKey` 는 프레임을 `remoteFrameId` 라는 맨 숫자로만 가리킨다. 내용을 고쳐도
    id 는 그대로라 이 축이 따로 필요하다. 세 갈래를 다 못으로 박아 둔다 — 하나만 어긋나도
    보관함에 두 벌이 남거나(과하게 새 키) 수정 전 그림이 나온다(모자라게 옛 키).
  */
  it("프레임을 아직 못 읽었으면 쓰던 키를 그대로 준다", () => {
    const ensure = useShootSession.getState().ensureComposeIdempotencyKey;

    expect(ensure("shot-a", DECORATED_THEME)).toBe("web-key-1");
    // 화면을 다시 열면 테마가 도착하기 전까지 내용을 모른다. 여기서 새 키를 잡으면
    // 진행 중인 합성이 버려지고 같은 네컷이 두 벌 접수된다.
    expect(ensure("shot-a", null)).toBe("web-key-1");
  });

  it("처음 읽은 프레임 내용은 키를 바꾸지 않고 새겨 둔다", () => {
    const ensure = useShootSession.getState().ensureComposeIdempotencyKey;

    expect(ensure("shot-a", null)).toBe("web-key-1");
    // 늦게 도착한 테마는 **지금 도는 작업이 쓴 내용**이다 — 새 키를 잡을 이유가 없다.
    expect(ensure("shot-a", DECORATED_THEME)).toBe("web-key-1");
    expect(useShootSession.getState().composeIdempotency?.frameContentKey).toBe(
      buildFrameContentKey(DECORATED_THEME),
    );
    // 그 뒤에 내용이 바뀌면 그때는 알아본다.
    expect(ensure("shot-a", EDITED_THEME)).toBe("web-key-2");
  });

  it("프레임 내용이 바뀌면 새 키를 잡고 수정 전 결과를 버린다", () => {
    const ensure = useShootSession.getState().ensureComposeIdempotencyKey;

    expect(ensure("shot-a", DECORATED_THEME)).toBe("web-key-1");
    useShootSession.getState().setImageResult({
      mediaId: 7,
      objectUrl: "https://example.com/before-edit.png",
      downloadUrl: "https://example.com/before-edit.png",
      displayName: "harucut",
    });

    expect(ensure("shot-a", EDITED_THEME)).toBe("web-key-2");
    // 그 그림은 수정 전 프레임으로 만든 것이다. 남겨 두면 화면이 다시 합성하지 않는다.
    expect(useShootSession.getState().imageResult).toBeNull();
  });

  it("조회 서명만 새로 받은 프레임은 같은 키를 쓴다", () => {
    const ensure = useShootSession.getState().ensureComposeIdempotencyKey;

    expect(ensure("shot-a", DECORATED_THEME)).toBe("web-key-1");
    expect(ensure("shot-a", RESIGNED_THEME)).toBe("web-key-1");
  });
});

/*
  합성이 되돌릴 수 없는 이유로 실패하면 결과 화면이 "프레임 다시 고르기" 를 안내한다.
  그 길이 예전에는 `/create` 의 reset() 을 지나며 **찍은 8장을 통째로 지웠다** — 문구는
  사진은 두고 프레임만 바꾼다는 뜻으로 읽히는데 실제로는 사진이 먼저 사라졌고,
  /create/select 에는 프레임을 바꾸는 UI 가 없어 우회로도 없었다.
*/
// 「최종적으로 완성되었을땐 다시 고르기를 막아야해」(2026-11-15). 완성본이 한 번 나오면 그 촬영은 끝이다.
describe("완성 표시", () => {
  const initial = useShootSession.getState();
  const asset = { mediaId: 7, displayName: "harucut_a", objectUrl: "blob:a" } as unknown as GeneratedFourcutAsset;

  afterEach(() => {
    useShootSession.setState(initial, true);
  });

  it("완성본이 들어오면 켜지고, 결과를 비워도 꺼지지 않는다", () => {
    useShootSession.getState().setImageResult(asset);
    expect(useShootSession.getState().completed).toBe("account");

    useShootSession.getState().clearResults();
    useShootSession.getState().setImageResult(null);
    expect(useShootSession.getState().completed).toBe("account");
  });

  // 비회원·기본 프레임이 없는 회원은 이 기기에서 그린다. 그 사진은 기록에 없어 세션을 지우면 사라진다.
  it("기기에서 그린 완성본이면 이 기기에만 있다고 남긴다", () => {
    useShootSession.getState().setImageResult({ ...asset, localBlob: new Blob(["jpeg"], { type: "image/jpeg" }) } as GeneratedFourcutAsset);
    expect(useShootSession.getState().completed).toBe("device");
  });

  it("새 촬영(사진 비우기·처음부터)에서만 꺼진다", () => {
    useShootSession.getState().setImageResult(asset);
    useShootSession.getState().resetShots();
    expect(useShootSession.getState().completed).toBeNull();

    useShootSession.getState().setImageResult(asset);
    useShootSession.getState().reset();
    expect(useShootSession.getState().completed).toBeNull();
  });
});

describe("프레임만 다시 고르기", () => {
  const initial = useShootSession.getState();

  afterEach(() => {
    useShootSession.setState(initial, true);
  });

  it("촬영본과 그것을 찍은 프레임·출처는 남기고 나머지를 되돌린다", () => {
    const store = useShootSession.getState();
    store.setSource("upload");
    store.setFrameId("classic-4");
    store.addShotPhotos(["data:image/jpeg;base64,a", "data:image/jpeg;base64,b"]);
    store.toggleSelect(0);
    store.setBorderColor("#1ED760");

    useShootSession.getState().resetFrameSelection();

    const next = useShootSession.getState();
    expect(next.shots).toHaveLength(2);
    expect(next.shotsFrameId).toBe("classic-4");
    expect(next.source).toBe("upload");
    // 프레임 선택은 처음으로 — 이 화면에 다시 고르러 왔으므로.
    expect(next.frameId).toBeNull();
    expect(next.selectedIndexes.every((slot) => slot === null)).toBe(true);
    expect(next.imageResult).toBeNull();
  });

  it("촬영본을 담을 때 어느 프레임으로 찍었는지 함께 남긴다", () => {
    const store = useShootSession.getState();
    store.setFrameId("grid-4");
    store.addShotPhoto("data:image/jpeg;base64,a");

    expect(useShootSession.getState().shotsFrameId).toBe("grid-4");

    // 프레임을 바꿔도 **이미 찍힌 사진의 출처**는 바뀌지 않는다. 그 비율로 잘려 있기 때문이다.
    useShootSession.getState().setFrameId("classic-4");
    useShootSession.getState().addShotPhoto("data:image/jpeg;base64,b");
    expect(useShootSession.getState().shotsFrameId).toBe("grid-4");
  });

  it("촬영본을 비우면 출처 프레임도 함께 비운다", () => {
    const store = useShootSession.getState();
    store.setFrameId("classic-4");
    store.addShotPhoto("data:image/jpeg;base64,a");

    useShootSession.getState().resetShots();

    expect(useShootSession.getState().shots).toHaveLength(0);
    expect(useShootSession.getState().shotsFrameId).toBeNull();
  });
});

// 갤러리에서 불러온 사진은 목록에만 올라가고 칸에는 눌러서 넣는다(2026-11-15 「올라간 다음에 선택해서 넣는 거야
// 자동으로 안 넣어져」). 그 전에는 빈 칸부터 차례로 들어갔다.
describe("갤러리에서 불러오기", () => {
  beforeEach(() => useShootSession.getState().reset());

  it("불러온 사진은 목록에만 담고 칸은 비워 둔다", () => {
    useShootSession.getState().addShotPhotos(["a", "b", "c", "d", "e", "f"]);
    const { shots, selectedIndexes } = useShootSession.getState();
    expect(shots).toEqual(["a", "b", "c", "d", "e", "f"]);
    expect(selectedIndexes).toEqual([null, null, null, null]);
  });

  it("이미 고른 칸은 더 불러와도 그대로다", () => {
    const store = useShootSession.getState();
    store.addShotPhotos(["a", "b"]);
    store.toggleSelect(1);
    useShootSession.getState().addShotPhotos(["c", "d"]);
    expect(useShootSession.getState().shots).toEqual(["a", "b", "c", "d"]);
    expect(useShootSession.getState().selectedIndexes).toEqual([1, null, null, null]);
  });
});

// 고르기와 빼기가 한 화면이 됐다(Codex 리뷰 #604) — 사진 하나를 빼도 다른 칸에 고른 사진은 그대로다.
describe("removeShotPhoto", () => {
  it("뺀 사진만 칸에서 빠지고, 뒤 사진들은 번호가 하나씩 당겨진다", () => {
    useShootSession.getState().reset();
    useShootSession.setState({ shots: ["a", "b", "c", "d", "e"], selectedIndexes: [4, 1, 0, 2] });
    useShootSession.getState().removeShotPhoto(1);
    const state = useShootSession.getState();
    expect(state.shots).toEqual(["a", "c", "d", "e"]);
    expect(state.selectedIndexes).toEqual([3, null, 0, 1]);
  });
});

// 3차 정리(2026-12-25) — 실행된 적 없던 갈래를 지금 동작 그대로 묶는다.
describe("buildFrameContentKey — 배경과 칸", () => {
  const key = (over: Partial<ThemeExportJson>) => buildFrameContentKey({ ...theme([component()]), ...over } as ThemeExportJson);

  it("그림 배경은 key 와 투명도만 본다 — 서명 주소·자산 번호로는 흔들리지 않는다", () => {
    const base = key({ background: { type: "IMAGE", key: "uploads/bg.png", opacity: 0.5 } });
    expect(key({ background: { type: "IMAGE", key: "uploads/bg.png", opacity: 0.5, url: "https://s3/a?sig=1", assetId: "As1" } })).toBe(base);
    expect(key({ background: { type: "IMAGE", key: "uploads/other.png", opacity: 0.5 } })).not.toBe(base);
    expect(key({ background: { type: "IMAGE", key: "uploads/bg.png", opacity: 0.6 } })).not.toBe(base);
  });

  it("그림 배경의 투명도를 생략한 것과 1 은 같고, key 를 생략한 것과 빈 글자는 같다", () => {
    expect(key({ background: { type: "IMAGE", key: "uploads/bg.png" } })).toBe(key({ background: { type: "IMAGE", key: "uploads/bg.png", opacity: 1 } }));
    expect(key({ background: { type: "IMAGE" } })).toBe(key({ background: { type: "IMAGE", key: "" } }));
  });

  it("배경이 없는 프레임은 단색·그림 배경과 다른 지문이다", () => {
    const none = key({ background: undefined });
    expect(none).toContain('"background":null');
    expect(none).not.toBe(key({ background: { type: "COLOR", value: "111827" } }));
    expect(none).not.toBe(key({ background: { type: "IMAGE" } }));
  });

  it("누끼 목록을 생략한 것은 null 로 남는다(전부 끈 목록과는 다른 지문)", () => {
    const omitted = key({ cellCutouts: undefined });
    expect(omitted).toContain('"cellCutouts":null');
    expect(omitted).not.toBe(key({ cellCutouts: [false, false, false, false] }));
  });

  it("자유 칸이 있으면 지문에 들어가고, 없으면 키 자체가 없다", () => {
    const cells = [0, 1, 2, 3].map((shotIndex) => ({ x: 0, y: 0, width: 100, height: 100, rotation: 0, shape: { type: "ELLIPSE" as const }, shotIndex }));
    const fixed = key({});
    const free = key({ cells });
    expect(fixed).not.toContain('"cells"');
    expect(free).toContain('"cells"');
    expect(key({ cells: cells.map((c, i) => (i === 0 ? { ...c, x: 5 } : c)) })).not.toBe(free);
  });
});

describe("그림을 바꾸는 선택과 바꾸지 않는 선택", () => {
  const initial = useShootSession.getState();
  const asset = { mediaId: 7, displayName: "harucut_a", objectUrl: "blob:a" } as unknown as GeneratedFourcutAsset;

  afterEach(() => {
    useShootSession.setState(initial, true);
  });

  it.each([
    ["프레임", () => useShootSession.getState().setFrameId("grid-4")],
    ["꾸민 프레임", () => useShootSession.getState().setRemoteFrameId(7)],
    ["테두리 색", () => useShootSession.getState().setBorderColor("#000000")],
    ["보정", () => useShootSession.getState().setOutputFilter(useShootSession.getState().outputFilter)],
  ])("%s 을(를) 바꾸면 앞서 만든 완성본을 비운다", (_label, change) => {
    useShootSession.getState().setImageResult(asset);
    change();
    expect(useShootSession.getState().imageResult).toBeNull();
    // 완성 표시는 그대로다 — 끝난 촬영을 다시 열지 않는다.
    expect(useShootSession.getState().completed).toBe("account");
  });

  it("사진 이름은 그림을 바꾸지 않는다 — 완성본을 그대로 둔다", () => {
    useShootSession.getState().setImageResult(asset);
    useShootSession.getState().setPhotoName("바다에서");
    expect(useShootSession.getState().photoName).toBe("바다에서");
    expect(useShootSession.getState().imageResult).toBe(asset);
  });

  it("고른 값은 그대로 남는다", () => {
    useShootSession.getState().setBorderColor("#123456");
    useShootSession.getState().setRemoteFrameId(9);
    expect(useShootSession.getState()).toMatchObject({ borderColor: "#123456", remoteFrameId: 9 });
  });
});

describe("쓰던 멱등키를 버리는 두 길", () => {
  const initial = useShootSession.getState();
  const asset = { mediaId: 7, displayName: "harucut_a", objectUrl: "blob:a" } as unknown as GeneratedFourcutAsset;

  beforeEach(() => {
    mockIdempotencyKeySeq = 0;
    useShootSession.setState(initial, true);
  });
  afterEach(() => {
    useShootSession.setState(initial, true);
  });

  // 조회가 실패해 지문이 null 인 세션에서도, 저장이 성공했다는 사실만으로 키를 버린다(D-4).
  it("지금 촬영에 쓰는 프레임을 고쳐 저장하면 키와 완성본을 버리고, 다음은 새 키다", () => {
    useShootSession.getState().setRemoteFrameId(7);
    const ensure = useShootSession.getState().ensureComposeIdempotencyKey;
    expect(ensure("shot-a", null)).toBe("web-key-1");
    useShootSession.getState().setImageResult(asset);

    useShootSession.getState().noteRemoteFrameEdited(7);

    expect(useShootSession.getState().composeIdempotency).toBeNull();
    expect(useShootSession.getState().imageResult).toBeNull();
    expect(ensure("shot-a", null)).toBe("web-key-2");
  });

  it.each([[8], [null]])("다른 프레임(%s)을 고친 것은 이 촬영과 무관하다 — 키도 완성본도 그대로", (edited) => {
    useShootSession.getState().setRemoteFrameId(7);
    const ensure = useShootSession.getState().ensureComposeIdempotencyKey;
    expect(ensure("shot-a", null)).toBe("web-key-1");
    useShootSession.getState().setImageResult(asset);

    useShootSession.getState().noteRemoteFrameEdited(edited as number);

    expect(useShootSession.getState().imageResult).toBe(asset);
    expect(ensure("shot-a", null)).toBe("web-key-1");
  });

  it("키만 버리기(discardComposeIdempotency)는 완성본·사진을 건드리지 않는다", () => {
    const ensure = useShootSession.getState().ensureComposeIdempotencyKey;
    useShootSession.getState().addShotPhoto("data:image/jpeg;base64,cA==");
    expect(ensure("shot-a")).toBe("web-key-1");
    useShootSession.getState().setImageResult(asset);

    useShootSession.getState().discardComposeIdempotency();

    expect(useShootSession.getState().composeIdempotency).toBeNull();
    expect(useShootSession.getState().imageResult).toBe(asset);
    expect(useShootSession.getState().shots).toHaveLength(1);
    expect(ensure("shot-a")).toBe("web-key-2");
  });
});

describe("buildFrameContentKey — 같은 zIndex", () => {
  // 그리는 쪽의 정렬이 안정 정렬이라, 번호가 같으면 배열에서 앞선 것이 아래에 깔린다. 그 차례가 바뀌면 다른 그림이다.
  it("번호가 같은 두 레이어는 배열 순서가 곧 겹치는 차례다", () => {
    const a = component({ source: "uploads/a.png", zIndex: 3 });
    const b = component({ source: "uploads/b.png", zIndex: 3 });
    expect(buildFrameContentKey(theme([a, b]))).not.toBe(buildFrameContentKey(theme([b, a])));
    // 번호를 1,2 로 풀어 적은 것과는 같다.
    expect(buildFrameContentKey(theme([a, b]))).toBe(buildFrameContentKey(theme([{ ...a, zIndex: 1 }, { ...b, zIndex: 2 }])));
  });
});
