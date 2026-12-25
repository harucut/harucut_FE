import { readShootDraft, writeShootDraft, deleteShootDraft, SHOOT_DRAFT_TTL, type ShootDraft } from "./shootSessionStorage";
import { useShootSession } from "./shootSessionStore";
import { serialize } from "node:v8";

const mockData = new Map<string, unknown>();
const mockPut = jest.fn((value: unknown, key: string) => {
  // IndexedDB와 마찬가지로 메타데이터에 함수가 섞이면 쓰기를 거부한다.
  if (key === "meta") serialize(value);
  mockData.set(key, value);
  return { result: key };
});
let mockFail = false;
// 저장소를 못 여는 자리(사생활 보호 모드·차단). 켜 두면 열기가 null 을 준다.
let mockOpenFails = false;
// 브라우저 저장 엔진은 기존 pendingGuestSave 테스트가 검사한다. 여기서는 사진·메타의
// 왕복, 만료, 중복 쓰기 방지와 손상된 저장물 처리를 검증한다.
jest.mock("./idbBlobStore", () => ({
  openBlobDatabase: async () => (mockOpenFails ? null : { close: jest.fn() }),
  runBlobTransaction: async (_db: unknown, _name: string, _mode: string, run: (store: unknown) => { result: unknown }) => {
    if (mockFail) throw new Error("QuotaExceededError");
    const store = {
      getAll: () => ({ result: [...mockData.values()] }),
      put: mockPut,
      delete: (key: string) => { mockData.delete(key); return { result: undefined }; },
      clear: () => { mockData.clear(); return { result: undefined }; },
      count: (key: string) => {
        const request = { result: mockData.has(key) ? 1 : 0, onsuccess: () => {} };
        queueMicrotask(() => request.onsuccess());
        return request;
      },
      openKeyCursor: () => {
        const keys = [...mockData.keys()];
        let index = 0;
        const request: { result: null | { key: string; continue: () => void }; onsuccess: () => void } = { result: null, onsuccess: () => {} };
        const next = () => {
          request.result = index < keys.length ? { key: keys[index++], continue: () => queueMicrotask(next) } : null;
          request.onsuccess();
        };
        queueMicrotask(next);
        return request;
      },
    };
    const result = run(store);
    // cursor와 count 요청이 끝나는 것을 흉내 낸다.
    for (let i = 0; i < 30; i++) await Promise.resolve();
    return result.result;
  },
}));

const now = 1_800_000_000_000;
const shots = [1, 2, 3, 4].map((n) => `data:image/jpeg;base64,${btoa(`photo${n}`)}`);
function draft(): ShootDraft {
  return { ...useShootSession.getState(), frameId: "classic-4", shotsFrameId: "classic-4", shots, selectedIndexes: [0, 1, 2, 3], composeIdempotency: null };
}
beforeEach(async () => {
  mockFail = false;
  mockOpenFails = false;
  await deleteShootDraft();
  mockPut.mockClear();
});

test("사진은 Blob으로 한 번만 쓰고 선택·필터·멱등키는 새로고침 뒤 그대로 복원한다", async () => {
  const initial = draft();
  const generationKey = JSON.stringify({ frameId: initial.frameId, remoteFrameId: null, borderColor: initial.borderColor, outputFilter: "NONE", imageSources: shots });
  initial.composeIdempotency = { generationKey, idempotencyKey: "one-job", frameContentKey: null };
  await writeShootDraft(initial, now);
  expect(mockPut.mock.calls.filter(([value]) => (value as { blob?: Blob }).blob instanceof Blob)).toHaveLength(4);
  expect(JSON.stringify(mockData.get("meta"))).not.toContain("data:image");
  mockPut.mockClear();
  await writeShootDraft({ ...initial, selectedIndexes: [3, 2, 1, 0] }, now);
  expect(mockPut).toHaveBeenCalledTimes(1);
  const restored = await readShootDraft(now);
  expect(restored?.shots).toEqual(shots);
  expect(restored?.selectedIndexes).toEqual([3, 2, 1, 0]);
  expect(restored?.composeIdempotency).toEqual(initial.composeIdempotency);
});

test("삭제한 컷의 Blob도 지우고 빈 세션으로 다시 읽을 수 있다", async () => {
  await writeShootDraft(draft(), now);
  await writeShootDraft({ ...draft(), shots: [], selectedIndexes: [null, null, null, null] }, now);
  expect(mockData.size).toBe(1);
  expect((await readShootDraft(now))?.shots).toEqual([]);
});

test("24시간 경과, 미래 시각, 손상된 사진은 보관소에서 제거한다", async () => {
  for (const readAt of [now + SHOOT_DRAFT_TTL + 1, now - 600_000]) {
    await writeShootDraft(draft(), now);
    expect(await readShootDraft(readAt)).toBeNull();
    expect(mockData.size).toBe(0);
  }
  await writeShootDraft(draft(), now);
  const photoKey = [...mockData.keys()].find((key) => key.startsWith("photo:"))!;
  mockData.delete(photoKey);
  expect(await readShootDraft(now)).toBeNull();
  expect(mockData.size).toBe(0);
});

test("쓰기 실패를 성공으로 삼지 않고 다음 시도에서 사진을 다시 쓴다", async () => {
  mockFail = true;
  await expect(writeShootDraft(draft(), now)).rejects.toThrow("QuotaExceededError");
  mockFail = false;
  await writeShootDraft(draft(), now);
  expect((await readShootDraft(now))?.shots).toEqual(shots);
});

test("다른 탭이 사진을 삭제해도 현재 사진을 빠짐없이 다시 보관한다", async () => {
  await writeShootDraft(draft(), now);
  mockData.clear();
  await writeShootDraft(draft(), now);
  expect((await readShootDraft(now))?.shots).toEqual(shots);
});

// 완성 표시(2026-11-15)도 새로고침을 건넌다 — 안 그러면 새로고침 한 번으로 끝난 촬영을 다시 고를 수 있다.
test("완성 표시는 새로고침 뒤에도 남는다", async () => {
  await writeShootDraft({ ...draft(), completed: "device" }, now);
  expect((await readShootDraft(now))?.completed).toBe("device");
});

// 꾸미기에서 붙인 사진 이름(2026-11-15)도 새로고침 뒤 그대로다.
test("사진 이름을 보관한다", async () => {
  await writeShootDraft({ ...draft(), photoName: "바다에서" }, now);
  expect((await readShootDraft(now))?.photoName).toBe("바다에서");
});

/*
  3차 정리(2026-12-25) — 실행된 적 없던 검사 갈래를 지금 동작 그대로 묶는다.
  보관물은 IndexedDB 에 남아 예전 판이 쓴 것·다른 탭이 바꾼 것이 실제로 들어온다.
*/
describe("메타 검사 — 하나라도 어긋나면 사진까지 통째로 비운다", () => {
  const meta = () => mockData.get("meta") as Record<string, unknown>;

  test.each<[string, (m: Record<string, unknown>) => void]>([
    ["모르는 프레임", (m) => { m.frameId = "not-a-frame"; }],
    ["찍은 프레임이 모르는 값", (m) => { m.shotsFrameId = "not-a-frame"; }],
    ["저장 프레임 번호 0", (m) => { m.remoteFrameId = 0; }],
    ["저장 프레임 번호가 소수", (m) => { m.remoteFrameId = 1.5; }],
    ["저장 프레임 번호가 글자", (m) => { m.remoteFrameId = "7"; }],
    ["모르는 출처", (m) => { m.source = "gallery"; }],
    ["사진 키가 배열이 아님", (m) => { m.shotKeys = "photo:a"; }],
    ["사진 키 모양이 다름", (m) => { m.shotKeys = ["photo:../x", ...(m.shotKeys as string[]).slice(1)]; }],
    ["사진 키가 숫자", (m) => { m.shotKeys = [1, 2, 3, 4]; }],
    ["사진 키가 24개 초과", (m) => { m.shotKeys = Array.from({ length: 25 }, (_, i) => `photo:${i}`); }],
    ["고른 칸이 배열이 아님", (m) => { m.selectedIndexes = null; }],
    ["고른 칸이 3개", (m) => { m.selectedIndexes = [0, 1, 2]; }],
    ["고른 번호가 사진 수 이상", (m) => { m.selectedIndexes = [0, 1, 2, 4]; }],
    ["고른 번호가 음수", (m) => { m.selectedIndexes = [0, 1, 2, -1]; }],
    ["고른 번호가 소수", (m) => { m.selectedIndexes = [0, 1, 2, 2.5]; }],
    ["테두리 색이 색 이름", (m) => { m.borderColor = "red"; }],
    ["테두리 색이 3자리", (m) => { m.borderColor = "#fff"; }],
    ["테두리 색이 숫자", (m) => { m.borderColor = 0; }],
    ["완성 표시가 모르는 값", (m) => { m.completed = true; }],
    ["사진 이름이 글자가 아님", (m) => { m.photoName = null; }],
    ["사진 이름이 너무 김", (m) => { m.photoName = "가".repeat(1000); }],
    ["모르는 보정", (m) => { m.outputFilter = "SEPIA_2019"; }],
    ["저장 시각 없음", (m) => { delete m.savedAt; }],
  ])("%s", async (_label, breakIt) => {
    await writeShootDraft(draft(), now);
    breakIt(meta());
    expect(await readShootDraft(now)).toBeNull();
    expect(mockData.size).toBe(0);
  });

  test.each<[string, (m: Record<string, unknown>) => void]>([
    ["저장 프레임 번호가 양의 정수", (m) => { m.remoteFrameId = 7; }],
    ["불러온 사진", (m) => { m.source = "upload"; }],
    ["# 없는 6자리 색", (m) => { m.borderColor = "A1b2C3"; }],
    ["프레임을 아직 안 고름", (m) => { m.frameId = null; m.shotsFrameId = null; }],
    ["비운 칸이 섞임", (m) => { m.selectedIndexes = [0, null, 2, null]; }],
    ["계정에 저장된 완성", (m) => { m.completed = "account"; }],
  ])("성한 값: %s 은 그대로 복원한다", async (_label, change) => {
    await writeShootDraft(draft(), now);
    change(meta());
    const restored = await readShootDraft(now);
    expect(restored?.shots).toEqual(shots);
    const { shotKeys: _keys, savedAt: _savedAt, ...rest } = meta();
    void _keys; void _savedAt;
    expect(restored).toMatchObject(rest);
  });

  test("메타 없이 사진만 남아 있으면 그 사진도 비운다", async () => {
    await writeShootDraft(draft(), now);
    mockData.delete("meta");
    expect(mockData.size).toBe(4);
    expect(await readShootDraft(now)).toBeNull();
    expect(mockData.size).toBe(0);
  });

  test("사진이 그림 형식이 아니면 통째로 비운다", async () => {
    await writeShootDraft(draft(), now);
    const key = [...mockData.keys()].find((k) => k.startsWith("photo:"))!;
    mockData.set(key, { key, blob: new Blob(["GIF89a"], { type: "image/gif" }) });
    expect(await readShootDraft(now)).toBeNull();
    expect(mockData.size).toBe(0);
  });

  test("PNG·WEBP 사진은 받아들인다", async () => {
    const mixed = ["data:image/png;base64,cA==", "data:image/webp;base64,dw==", ...shots.slice(0, 2)];
    await writeShootDraft({ ...draft(), shots: mixed }, now);
    expect((await readShootDraft(now))?.shots).toEqual(mixed);
  });
});

describe("합성 멱등키의 보관·복원", () => {
  const withKey = (generation: unknown, over: Record<string, unknown> = {}) => {
    const initial = draft();
    initial.composeIdempotency = {
      generationKey: typeof generation === "string" ? generation : JSON.stringify(generation),
      idempotencyKey: "one-job",
      frameContentKey: null,
      ...over,
    } as ShootDraft["composeIdempotency"];
    return initial;
  };
  const storedKey = () => (mockData.get("meta") as { composeIdempotency: unknown }).composeIdempotency;

  // 키가 가리키던 사진이 지금 목록에 없으면 그 키로 다시 보낼 수 없다 — 사진과 선택은 남기고 키만 버린다.
  test.each([
    ["지금 사진에 없는 원본을 가리킴", { imageSources: [...shots.slice(0, 3), "data:image/jpeg;base64,gone"] }],
    ["JSON 이 아님", "{broken"],
    ["원본 목록이 없음", { frameId: "classic-4" }],
  ])("쓸 때: %s → 키 없이 보관한다", async (_label, generation) => {
    await writeShootDraft(withKey(generation), now);
    expect(storedKey()).toBeNull();
    const restored = await readShootDraft(now);
    expect(restored?.composeIdempotency).toBeNull();
    expect(restored?.shots).toEqual(shots);
  });

  test("쓸 때: 원본은 사진 번호로 바꿔 남긴다(사진을 두 번 담지 않는다)", async () => {
    await writeShootDraft(withKey({ borderColor: "#000000", imageSources: [shots[3], shots[0], shots[1], shots[2]] }), now);
    expect(storedKey()).toEqual({
      generationKey: JSON.stringify({ borderColor: "#000000", imageSources: [3, 0, 1, 2] }),
      idempotencyKey: "one-job",
      frameContentKey: null,
    });
  });

  test.each<[string, (c: Record<string, unknown>) => void]>([
    ["키가 64자 초과", (c) => { c.idempotencyKey = "k".repeat(65); }],
    ["키가 글자가 아님", (c) => { c.idempotencyKey = 7; }],
    ["프레임 지문이 숫자", (c) => { c.frameContentKey = 7; }],
    ["합성 입력이 JSON 이 아님", (c) => { c.generationKey = "{broken"; }],
    ["원본 번호가 3개", (c) => { c.generationKey = JSON.stringify({ imageSources: [0, 1, 2] }); }],
    ["원본 번호가 사진 수 이상", (c) => { c.generationKey = JSON.stringify({ imageSources: [0, 1, 2, 4] }); }],
    ["원본 번호가 음수", (c) => { c.generationKey = JSON.stringify({ imageSources: [0, 1, 2, -1] }); }],
    ["원본 번호 자리에 글자", (c) => { c.generationKey = JSON.stringify({ imageSources: [0, 1, 2, "3"] }); }],
    ["원본 목록이 배열이 아님", (c) => { c.generationKey = JSON.stringify({ imageSources: "0123" }); }],
  ])("읽을 때: %s → 사진은 복원하고 키만 버린다", async (_label, breakIt) => {
    await writeShootDraft(withKey({ imageSources: shots }), now);
    breakIt(storedKey() as Record<string, unknown>);
    const restored = await readShootDraft(now);
    expect(restored?.shots).toEqual(shots);
    expect(restored?.composeIdempotency).toBeNull();
    expect(mockData.size).toBe(5);
  });

  test("읽을 때: 64자 키와 글자 지문은 그대로 복원한다", async () => {
    const initial = withKey({ imageSources: shots }, { idempotencyKey: "k".repeat(64), frameContentKey: "frame-v3" });
    await writeShootDraft(initial, now);
    expect((await readShootDraft(now))?.composeIdempotency).toEqual(initial.composeIdempotency);
  });
});

describe("보관을 거절하는 자리", () => {
  test("사진이 24장을 넘으면 던지고 아무것도 쓰지 않는다", async () => {
    const many = Array.from({ length: 25 }, (_, i) => `data:image/jpeg;base64,${btoa(`many${i}`)}`);
    await expect(writeShootDraft({ ...draft(), shots: many }, now)).rejects.toThrow("사진이 너무 많아 임시 보관할 수 없어요.");
    expect(mockPut).not.toHaveBeenCalled();
    expect(mockData.size).toBe(0);
  });

  test("24장까지는 보관한다", async () => {
    const many = Array.from({ length: 24 }, (_, i) => `data:image/jpeg;base64,${btoa(`many${i}`)}`);
    await writeShootDraft({ ...draft(), shots: many }, now);
    expect((await readShootDraft(now))?.shots).toEqual(many);
  });

  test("같은 사진이 두 칸에 있어도 Blob 은 한 번만 쓴다", async () => {
    const twice = [shots[0], shots[0], shots[1], shots[1]];
    await writeShootDraft({ ...draft(), shots: twice }, now);
    expect(mockPut.mock.calls.filter(([value]) => (value as { blob?: Blob }).blob instanceof Blob)).toHaveLength(2);
    expect((await readShootDraft(now))?.shots).toEqual(twice);
  });

  test("저장소를 못 열면 읽기·쓰기·지우기 모두 같은 말로 던진다", async () => {
    mockOpenFails = true;
    const message = "촬영 임시 보관소를 열 수 없어요.";
    await expect(readShootDraft(now)).rejects.toThrow(message);
    await expect(writeShootDraft(draft(), now)).rejects.toThrow(message);
    await expect(deleteShootDraft()).rejects.toThrow(message);
    expect(mockPut).not.toHaveBeenCalled();
  });
});
