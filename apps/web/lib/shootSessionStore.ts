"use client";

import { create } from "zustand";
import type { FrameId } from "@/constants/frames";
import { newIdempotencyKey } from "@/lib/composeApi";
import { isBlankSourceComponent } from "@/lib/frameApi";
import type { GeneratedFourcutAsset } from "@/lib/fourcutOutput";
import {
  createEmptySlots,
  toggleIndexInSlots,
  type SelectionSlot,
} from "@/lib/selection";
import {
  DEFAULT_FOURCUT_FILTER,
  type FourcutFilterId,
} from "@/lib/frameFilters";
import { DEFAULT_FRAME_BACKGROUND_COLOR } from "@/lib/themeBackground";
import type { ThemeExportJson } from "@/lib/types/themeEditor";

/**
 * 네 컷에 넣을 사진이 어디서 왔는지.
 *
 * 사진이 자리잡은 뒤로는(4장 고르기 → 서버 합성 → 내려받기) 출처를 알 필요가 없다 —
 * 갤러리에서 고른 사진도 촬영본과 같은 data URL 이라 뒤 단계가 둘을 구분하지 않는다.
 * 다만 화면에 뭐라고 쓸지는 달라진다("촬영한 사진이 없어요" / "불러온 사진이 없어요").
 */
type ShootSource = "camera" | "upload";

/**
 * 진행 중인 합성의 멱등키와, 그 키를 잡을 때 쓴 입력(`generationKey`).
 *
 * 키를 결과 화면 컴포넌트가 들고 있으면 화면을 나갔다 들어올 때마다 새로 잡힌다.
 * 그런데 화면을 떠나도 **이미 접수된 합성은 서버에서 계속 돈다** — 결과 화면의 cleanup 은
 * 화면 갱신만 막을 뿐 요청을 되돌리지 못한다. 그래서 재진입이 새 키로 다시 접수하면
 * 같은 네컷이 보관함에 두 벌 남는다. 키는 컴포넌트가 아니라 세션이 들고 있어야 한다.
 */
type ComposeIdempotency = {
  generationKey: string;
  /**
   * 이 키를 잡을 때 본 **프레임 내용**의 지문. 아직 못 읽었으면 null.
   *
   * `generationKey` 는 프레임을 `remoteFrameId` 라는 맨 숫자로만 가리킨다. 내용을 고쳐도
   * id 는 그대로라(수정은 같은 id 로 가는 PUT 이다) 지문을 따로 들고 있어야 한다.
   */
  frameContentKey: string | null;
  idempotencyKey: string;
};

/** 키 순서에 흔들리지 않게 직렬화한다. 같은 내용이 순서 때문에 다른 지문이 되면 안 된다. */
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;

  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1));

  return `{${entries
    .map(([key, entry]) => `${JSON.stringify(key)}:${stableStringify(entry)}`)
    .join(",")}}`;
}

/**
 * 꾸민 프레임의 **내용** 지문. 프레임을 아직 못 읽었으면 null(= 모른다).
 *
 * 왜 필요한가: 배경·스티커를 고쳐도 `remoteFrameId` 는 그대로다. id 만으로 멱등키를
 * 잡으면 고친 뒤 다시 만들 때 서버가 **수정 전 작업을 재생한다**(같은 키 = 새로 그리지
 * 않는다, docs/backend-contract.md D-4). `FrameResponse.version` 은 저장할 때마다 올라
 * 그림이 그대로여도 달라지므로, 서버가 내려준 **내용 자체**로 지문을 만든다.
 *
 * 렌더 전용 주소(`renderUrl`, `background.url`)는 뺀다 — 서명 URL 이라 같은 프레임을 다시
 * 읽을 때마다 달라진다. 넣으면 내용이 그대로인데도 매번 새 키가 나가 같은 네컷이 보관함에
 * 두 벌 남는다. `id` 도 뺀다(서버가 다시 매기는 값이다).
 *
 * **저장 요청에서 빠지는 컴포넌트도 뺀다**(`isBlankSourceComponent` — 규칙의 소유자는
 * `lib/frameApi.ts` 다). 글자를 지운 TEXT 는 `toCreateFrameRequest` 가 요청에서 빼므로
 * 서버가 그리는 그림에 없다. 지문에 남겨 두면 **서버에 가지도 않는 레이어**를 옮기거나
 * 지우기만 해도 내용이 달라진 것으로 보여, 같은 그림이 새 멱등키로 두 벌 접수된다.
 * 서버에서 읽어 온 프레임에는 애초에 빈 레이어가 없으므로 그쪽에는 영향이 없다.
 *
 * 레이어는 **정규형**으로 바꿔서 넣는다(`withCanonicalLayerOrder`) — `zIndex` 로 안정
 * 정렬한 뒤 번호를 1,2,3… 으로 다시 매긴다. 그림에 나타나는 것은 겹치는 **차례**뿐이고,
 * 번호도 배열 순서도 아니다.
 */
/**
 * 겹치는 차례를 **정규형**으로 만든다 — `zIndex` 로 안정 정렬한 뒤 1,2,3… 을 다시 매긴다.
 *
 * 두 가지 오탐을 같이 막는다.
 *  - **번호의 구멍**: 편집기의 `normalizeZ` 는 빈 레이어까지 세어 번호를 매긴다. 빈 TEXT 를
 *    스티커 사이에서 옮기기만 해도 살아남은 레이어의 번호가 밀린다.
 *  - **배열 순서**: 레이어 순서를 쥔 것은 `zIndex` 다 — 그리는 쪽이 둘 다 `zIndex` 로
 *    정렬한다(`canvas/renderThemePreview.ts:124`, `theme/editor/canvas/CanvasStage.tsx:124`).
 *    그래서 서버가 같은 컴포넌트를 다른 배열 순서로 돌려줘도 그림은 같다. 배열 순서를
 *    그대로 지문에 넣으면 그때마다 새 멱등키가 나가 같은 네컷이 두 벌 남는다.
 *
 * 같은 번호면 원래 배열 순서로 가른다(안정 정렬) — 그리는 쪽의 `sort` 도 안정 정렬이라
 * 같은 차례가 된다.
 */
function withCanonicalLayerOrder<T extends { zIndex: number }>(
  components: T[],
): T[] {
  return components
    .map((component, index) => ({ component, index }))
    .sort((a, b) => a.component.zIndex - b.component.zIndex || a.index - b.index)
    .map(({ component }, rank) => ({ ...component, zIndex: rank + 1 }));
}

export function buildFrameContentKey(
  theme: ThemeExportJson | null | undefined,
): string | null {
  if (!theme) return null;

  return stableStringify({
    frameId: theme.frameId,
    background:
      theme.background == null
        ? null
        : theme.background.type === "COLOR"
          ? { type: "COLOR", value: theme.background.value }
          : {
              type: "IMAGE",
              key: theme.background.key ?? "",
              opacity: theme.background.opacity ?? 1,
            },
    // 없앤 배경 지우기(2026-12-31)의 자리. 빼면 배포 순간 만들던 네컷의 지문이 바뀌어 같은 사진이 두 벌 남는다.
    cellCutouts: [false, false, false, false],
    // 자유 사진 칸(P5)을 고치면 다른 네컷이다 — 지문이 달라야 새 멱등키가 잡힌다.
    // 고정 레이아웃이면 키를 넣지 않는다 — 넣으면 배포 직후 진행 중이던 세션의 지문이 바뀐다.
    ...(theme.cells ? { cells: theme.cells } : {}),
    components: withCanonicalLayerOrder(
      theme.components.filter((component) => !isBlankSourceComponent(component)),
    ).map((component) => ({
      type: component.type,
      source: component.source,
      x: component.x,
      y: component.y,
      width: component.width,
      height: component.height,
      scale: component.scale,
      rotation: component.rotation,
      zIndex: component.zIndex,
      styleJson: component.styleJson ?? null,
    })),
  });
}

/** 완성본이 있는 곳 — 계정 기록(서버 합성) 또는 이 기기(기기 합성). completed 주석 참고. */
type ShootCompletion = "account" | "device";

export type ShootSessionState = {
  frameId: FrameId | null;
  remoteFrameId: number | null;
  source: ShootSource;
  // 촬영본은 data URL 문자열 배열이다. 갤러리에서 불러온 사진도 같은 형태로 맞춰 담는다.
  shots: string[];
  /**
   * 지금 들고 있는 촬영본이 **어느 프레임으로** 찍혔는지.
   *
   * 촬영본은 그 프레임의 슬롯 비율로 잘려 저장된다(useCaptureFlow 의 capturePhotoToDataUrl).
   * 그래서 프레임만 바꿔 다시 쓰려면 새 프레임의 슬롯 비율이 같은지 봐야 한다 —
   * 세로 4컷(가로 1.42)으로 찍은 사진을 네모 4컷(세로 0.71)에 넣으면 얼굴이 잘려 나간다.
   */
  shotsFrameId: FrameId | null;
  selectedIndexes: SelectionSlot[];
  /**
   * 꾸미기에서 고른 테두리 색. 기본 프레임에만 쓴다 — 저장한(꾸민) 프레임은 프레임에 저장된 배경이 정하고 꾸미기에
   * 고르기가 없다(components/frame/FrameOutputOptionsPanel.tsx 의 hasCustomFrame).
   */
  borderColor: string;
  outputFilter: FourcutFilterId;
  /**
   * 꾸미기에서 붙인 사진 이름(2026-11-15 「사진 이름도 마지막에 바꾸는 게 아니라 꾸미기에서 넣으면 되지 않을까?」).
   * 비워 두면 날짜·시간 이름(buildDefaultDisplayName)이 붙는다. 완성 뒤 이름 바꾸기는 기록에서만 한다.
   */
  photoName: string;
  imageResult: GeneratedFourcutAsset | null;
  composeIdempotency: ComposeIdempotency | null;
  /**
   * 완성본이 나왔고 그것이 어디에 있는가(2026-11-15). null 이면 아직 안 끝난 촬영이다.
   *
   * 끝난 촬영은 사진을 다시 고르거나 이어 찍지 않는다 — 사용자 결정: 「최종적으로 완성되었을땐 다시 고르기를
   * 막아야해」. 완성 화면의 「사진 다시 고르기」만 빼면 기기 뒤로가기와 /create 의 「이어서 만들기」로 여전히
   * 돌아갔다. 그래서 길이 아니라 세션에 표시한다 — 촬영 단계 화면은 이 값을 보고 완성 화면으로 보낸다
   * (ShootSessionBoundary).
   *
   * - `account`: 계정 기록에 남았다(서버 합성). /create 은 새 촬영으로 시작한다 — 사진은 기록에서 본다.
   * - `device`: 이 기기에서 그렸다(비회원). 비회원 사진은 이 기기에 남기지 않으므로(lib/shootSessionPersistence.ts)
   *   이 탭을 떠나면 사라진다 — 완성 화면에서 저장하거나 「로그인하고 보관하기」로 옮긴다. /create 에 오면 새 촬영이다
   *   (2026-11-15 「비회원 촬영하던 사진 관리 안 해도 될 거 같아」 — 그 전에는 「완성한 사진이 있어요」로 다시 보게 했다).
   *
   * 회원은 새로고침 뒤에도 막혀야 하므로 임시 보관에 같이 싣는다. 새 촬영(reset·resetShots)에서 풀린다.
   */
  completed: ShootCompletion | null;

  setFrameId: (id: FrameId) => void;
  setSource: (source: ShootSource) => void;
  setRemoteFrameId: (id: number | null) => void;
  setBorderColor: (color: string) => void;
  setOutputFilter: (filter: FourcutFilterId) => void;
  setPhotoName: (name: string) => void;
  setImageResult: (asset: GeneratedFourcutAsset | null) => void;
  ensureComposeIdempotencyKey: (
    generationKey: string,
    frameTheme?: ThemeExportJson | null,
  ) => string;
  noteRemoteFrameEdited: (remoteFrameId: number) => void;
  /**
   * 서버가 실패로 **확정한** 합성을 다시 시도할 때 부른다. 같은 키로 다시 보내면 서버는 그 실패한 작업을 그대로 돌려준다 —
   * 키를 버려야 새 작업으로 접수된다. 아직 결과를 모르는 폴링 시간 초과에는 부르지 않는다(진행 중인 작업을 이어받아야 한다).
   */
  discardComposeIdempotency: () => void;
  clearResults: () => void;
  toggleSelect: (index: number) => void;
  addShotPhoto: (photoDataUrl: string) => void;
  addShotPhotos: (photoDataUrls: string[]) => void;
  removeShotPhoto: (index: number) => void;
  resetShots: () => void;
  /**
   * **촬영본은 두고** 프레임 선택만 처음으로 돌린다.
   *
   * 합성이 되돌릴 수 없는 이유로 실패했을 때 결과 화면이 "프레임 다시 고르기" 를 안내하는데,
   * 예전에는 그 길이 `/create` 의 마운트 effect 가 부르는 `reset()` 을 지나며 찍은 8장을
   * 통째로 지웠다. 안내 문구는 사진은 두고 프레임만 바꾼다는 뜻으로 읽히는데 실제로는
   * 사진이 먼저 사라졌다. 다시 찍는 것 말고는 우회로도 없었다.
   */
  resetFrameSelection: () => void;
  reset: () => void;
};

/**
 * 새로고침 너머로 남기는 필드. **목록은 여기 한 벌이다** — 임시 보관의 타입
 * (lib/shootSessionStorage.ts 의 `ShootDraft`)과 「바뀌면 저장한다」의 감시 대상
 * (lib/shootSessionPersistence.ts)이 이 배열에서 나온다. 따로 적으면 한 곳을 빠뜨린 필드가
 * 바뀌어도 저장되지 않는다.
 */
export const SHOOT_DRAFT_FIELDS = [
  "frameId",
  "remoteFrameId",
  "source",
  "shots",
  "shotsFrameId",
  "selectedIndexes",
  "borderColor",
  "outputFilter",
  "photoName",
  "composeIdempotency",
  "completed",
] as const;

const initialState: Pick<
  ShootSessionState,
  (typeof SHOOT_DRAFT_FIELDS)[number] | "imageResult"
> = {
  frameId: null,
  remoteFrameId: null,
  source: "camera",
  shots: [],
  shotsFrameId: null,
  selectedIndexes: createEmptySlots(),
  borderColor: DEFAULT_FRAME_BACKGROUND_COLOR,
  outputFilter: DEFAULT_FOURCUT_FILTER,
  photoName: "",
  imageResult: null,
  composeIdempotency: null,
  completed: null,
};

export const useShootSession = create<ShootSessionState>((set, get) => ({
  ...initialState,

  setFrameId: (frameId) =>
    set({
      frameId,
      imageResult: null,
    }),

  setRemoteFrameId: (id) =>
    set({
      remoteFrameId: id,
      imageResult: null,
    }),

  setBorderColor: (borderColor) =>
    set({
      borderColor,
      imageResult: null,
    }),

  setOutputFilter: (outputFilter) =>
    set({
      outputFilter,
      imageResult: null,
    }),

  // 이름은 그림을 바꾸지 않는다 — 완성본을 비우지 않는다.
  setPhotoName: (photoName) => set({ photoName }),

  // 완성본이 들어오는 순간 이 촬영은 끝난다(completed 주석). 비울 때는 표시를 건드리지 않는다 — 끝난 촬영을 다시 열지 않는다.
  setImageResult: (imageResult) =>
    set(imageResult ? { imageResult, completed: imageResult.localBlob ? "device" : "account" } : { imageResult }),

  /**
   * 이번 합성이 쓸 멱등키를 돌려준다. 같은 입력이면 이미 잡아 둔 키를 그대로 준다.
   *
   * 위 설정 함수들은 `imageResult` 만 비우고 이 값은 건드리지 않는다 — 비울 필요가 없다.
   * 입력이 바뀌면 `generationKey` 가 달라져 여기서 키를 새로 잡는다. 반대로 옛 키를 그냥
   * 남겨 두면 서버가 예전 작업을 재생해서, 사용자가 사진이나 색을 바꿔도 예전 그림이 나온다.
   *
   * `frameTheme` 은 **`generationKey` 가 못 보는 축**이다. 프레임 내용을 고쳐도
   * `remoteFrameId` 는 그대로라 `generationKey` 가 안 변하므로, 내용을 지문으로 바꿔
   * (`buildFrameContentKey`) 세 갈래로 나눈다.
   *
   *  - 아직 **못 읽었을 때**(null): 쓰던 키를 그대로 준다. 테마는 네트워크로 늦게 오는데,
   *    모른다고 새 키를 잡으면 진행 중인 합성이 버려지고 같은 네컷이 두 벌 접수된다.
   *  - **처음 알게 됐을 때**: 지금 도는 작업이 쓴 내용이므로 키는 두고 지문만 새긴다.
   *  - **달라졌을 때**: 사용자가 프레임을 고친 것이다. 새 키를 잡고, 같이 `imageResult` 도
   *    버린다 — 그 그림은 수정 전 프레임으로 만든 것이라 화면에 남겨 두면 안 된다.
   */
  ensureComposeIdempotencyKey: (generationKey, frameTheme = null) => {
    const frameContentKey = buildFrameContentKey(frameTheme);
    const current = get().composeIdempotency;

    if (current?.generationKey === generationKey) {
      if (frameContentKey == null) return current.idempotencyKey;

      if (current.frameContentKey == null) {
        set({ composeIdempotency: { ...current, frameContentKey } });
        return current.idempotencyKey;
      }

      if (current.frameContentKey === frameContentKey) return current.idempotencyKey;
    }

    const idempotencyKey = newIdempotencyKey();
    set({
      composeIdempotency: { generationKey, frameContentKey, idempotencyKey },
      imageResult: null,
    });
    return idempotencyKey;
  },

  /**
   * 우리 편집기에서 프레임을 **고쳐 저장했을 때** 부른다. 쓰던 멱등키와 결과를 버린다.
   *
   * 왜 지문만으로는 부족한가: 위 `buildFrameContentKey` 지문은 프레임 **조회가 성공했을
   * 때만** 생긴다. 첫 조회가 실패한 세션은 지문이 `null` 로 남고, 그 뒤 프레임을 고쳐도
   * `ensureComposeIdempotencyKey` 가 「처음 알게 됐을 때」로 보고 쓰던 키를 유지한다 —
   * 서버가 수정 전 작업을 재생한다(docs/backend-contract.md D-4).
   *
   * 저장은 조회와 달리 **실패할 수 없는 사실**이다. 200 이 돌아왔으면 내용이 바뀐 것이
   * 확실하므로, 지문을 못 읽었더라도 여기서 키를 버릴 수 있다.
   *
   * 지금 촬영에 쓰는 프레임일 때만 버린다 — 다른 프레임을 고친 것은 이 결과와 무관하다.
   */
  noteRemoteFrameEdited: (editedFrameId) => {
    if (get().remoteFrameId !== editedFrameId) return;

    set({ composeIdempotency: null, imageResult: null });
  },

  discardComposeIdempotency: () => set({ composeIdempotency: null }),

  clearResults: () =>
    set({
      imageResult: null,
    }),

  setSource: (source) => set({ source }),

  toggleSelect: (index) =>
    set({
      selectedIndexes: toggleIndexInSlots(get().selectedIndexes, index),
      imageResult: null,
    }),

  // 담을 때 어느 프레임으로 찍었는지 함께 남긴다(shotsFrameId 주석 참고).
  addShotPhoto: (photoDataUrl) =>
    set((state) => ({
      shots: [...state.shots, photoDataUrl],
      shotsFrameId: state.shotsFrameId ?? state.frameId,
      imageResult: null,
    })),

  addShotPhotos: (photoDataUrls) =>
    set((state) => ({
      shots: [...state.shots, ...photoDataUrls],
      shotsFrameId: state.shotsFrameId ?? state.frameId,
      imageResult: null,
    })),

  // 한 장을 빼면 그 뒤 사진의 번호가 하나씩 당겨진다. 고른 자리는 번호로 들고 있으므로
  // 같이 비운다 — 그대로 두면 사용자가 고른 것과 다른 사진이 슬롯에 들어간다.
  removeShotPhoto: (index) =>
    set((state) => ({
      shots: state.shots.filter((_, i) => i !== index),
      // 고르기와 빼기가 한 화면이다 — 뺀 사진만 칸에서 빠지고, 뒤 사진들은 번호가 하나씩 당겨진다. 다른 칸은 그대로 둔다.
      selectedIndexes: state.selectedIndexes.map((s) => (s == null || s === index ? null : s > index ? s - 1 : s)),
      imageResult: null,
    })),

  resetShots: () =>
    set(() => ({
      shots: [],
      shotsFrameId: null,
      selectedIndexes: createEmptySlots(),
      imageResult: null,
      completed: null,
    })),

  resetFrameSelection: () =>
    set((state) => ({
      ...initialState,
      // 지키는 것: 찍은 사진과 그 사진이 어느 프레임으로 찍혔는지, 그리고 출처.
      shots: state.shots,
      shotsFrameId: state.shotsFrameId,
      source: state.source,
    })),

  reset: () => set(() => initialState),
}));
