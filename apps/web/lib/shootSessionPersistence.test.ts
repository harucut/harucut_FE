const mockRead = jest.fn();
const mockWrite = jest.fn();
const mockDelete = jest.fn();
jest.mock("./shootSessionStorage", () => ({
  readShootDraft: (...args: unknown[]) => mockRead(...args),
  writeShootDraft: (...args: unknown[]) => mockWrite(...args),
  deleteShootDraft: (...args: unknown[]) => mockDelete(...args),
}));
beforeEach(() => {
  jest.resetModules();
  jest.clearAllMocks();
  localStorage.clear();
  mockRead.mockResolvedValue(null);
  mockWrite.mockResolvedValue(undefined);
  mockDelete.mockResolvedValue(undefined);
});
async function modules() {
  const persistence = await import("./shootSessionPersistence");
  const { useShootSession } = await import("./shootSessionStore");
  return { ...persistence, useShootSession };
}

test("복원이 끝나기 전에는 준비 상태가 아니며 한 번만 읽는다", async () => {
  let restore!: (value: unknown) => void;
  mockRead.mockImplementation(() => new Promise((resolve) => { restore = resolve; }));
  const m = await modules();
  const first = m.initializeShootSession();
  expect(m.initializeShootSession()).toBe(first);
  expect(m.useShootPersistence.getState().ready).toBe(false);
  restore({ shots: ["data:image/jpeg;base64,cGhvdG8="], frameId: "classic-4" });
  await first;
  expect(m.useShootPersistence.getState().ready).toBe(true);
  expect(m.useShootSession.getState().shots).toHaveLength(1);
  expect(mockRead).toHaveBeenCalledTimes(1);
});

test("로그아웃 전에 시작된 복원이 뒤늦게 끝나도 사진을 되살리지 않는다", async () => {
  let restore!: (value: unknown) => void;
  mockRead.mockImplementation(() => new Promise((resolve) => { restore = resolve; }));
  const m = await modules();
  const initializing = m.initializeShootSession();
  await m.clearShootSession();
  restore({ shots: ["private photo"] });
  await initializing;
  expect(m.useShootSession.getState().shots).toEqual([]);
  expect(mockDelete).toHaveBeenCalled();
});

test("연속 선택은 최신 상태를 쓰며 로그아웃이 대기 중 쓰기를 취소한다", async () => {
  const m = await modules();
  await m.initializeShootSession();
  m.useShootSession.getState().setFrameId("classic-4");
  m.useShootSession.getState().setFrameId("wide-4");
  await m.flushShootSession();
  expect(mockWrite).toHaveBeenCalledTimes(1);
  expect(mockWrite.mock.calls[0][0].frameId).toBe("wide-4");
  mockWrite.mockClear();
  m.useShootSession.getState().addShotPhoto("data:image/jpeg;base64,cA==");
  await m.clearShootSession();
  expect(mockWrite).not.toHaveBeenCalled();
  expect(m.useShootSession.getState().shots).toEqual([]);
});

test("지우기 실패 기록이 있으면 다음 시작에서 옛 사진을 읽지 않는다", async () => {
  localStorage.setItem("harucut:shoot-cleared-at", "1");
  const m = await modules();
  await m.initializeShootSession();
  expect(mockRead).not.toHaveBeenCalled();
  expect(mockDelete).toHaveBeenCalled();
});

test("보관 실패를 표시하고 후속 쓰기 성공 시 해제한다", async () => {
  const m = await modules();
  await m.initializeShootSession();
  mockWrite.mockRejectedValueOnce(new Error("QuotaExceededError"));
  m.useShootSession.getState().setFrameId("classic-4");
  await m.flushShootSession();
  expect(m.useShootPersistence.getState().error).toBe(true);
  m.useShootSession.getState().setFrameId("wide-4");
  await m.flushShootSession();
  expect(m.useShootPersistence.getState().error).toBe(false);
});

/*
  비회원이 찍던 사진은 이 기기에 남기지 않는다(2026-11-15 「비회원 촬영하던 사진 관리 안 해도 될 거 같아. 지워버려」).
  예전에 남긴 것은 읽지 않고 지우며, 찍는 동안에도 쓰지 않는다. 지우기에 실패해도 「임시 보관하지 못했어요」를 띄우지 않는다.
*/
describe("비회원", () => {
  async function asGuest() {
    const m = await modules();
    const { useGuestTrialStore } = await import("./guestTrialStore");
    useGuestTrialStore.setState({ accessMode: "guest", hydrated: true });
    return { ...m, useGuestTrialStore };
  }

  test("예전에 남긴 사진은 읽지 않고 지운다", async () => {
    const m = await asGuest();
    await m.initializeShootSession();
    expect(mockRead).not.toHaveBeenCalled();
    expect(mockDelete).toHaveBeenCalledTimes(1);
    expect(m.useShootPersistence.getState()).toMatchObject({ ready: true, error: false });
  });

  test("찍는 동안에도 이 기기에 쓰지 않는다", async () => {
    const m = await asGuest();
    await m.initializeShootSession();
    m.useShootSession.getState().setFrameId("classic-4");
    m.useShootSession.getState().addShotPhoto("data:image/jpeg;base64,cA==");
    await m.flushShootSession();
    expect(mockWrite).not.toHaveBeenCalled();
    expect(m.useShootSession.getState().shots).toHaveLength(1);
  });

  test("지우기에 실패해도 보관 실패 안내를 띄우지 않는다", async () => {
    mockDelete.mockRejectedValueOnce(new Error("blocked"));
    const m = await asGuest();
    await m.initializeShootSession();
    expect(m.useShootPersistence.getState()).toMatchObject({ ready: true, error: false });
  });

  test("로그인해 회원이 되면 그때부터 다시 남긴다", async () => {
    const m = await asGuest();
    await m.initializeShootSession();
    m.useGuestTrialStore.setState({ accessMode: "member", hydrated: true });
    m.useShootSession.getState().setFrameId("wide-4");
    await m.flushShootSession();
    expect(mockWrite).toHaveBeenCalledTimes(1);
  });
});

// 3차 정리(2026-12-25) — 실행된 적 없던 갈래를 지금 동작 그대로 묶는다.
test("보관하지 않는 값(완성본)만 바뀌면 쓰지 않는다", async () => {
  const m = await modules();
  await m.initializeShootSession();
  m.useShootSession.getState().setImageResult(null);
  m.useShootSession.setState({ imageResult: null });
  await m.flushShootSession();
  expect(mockWrite).not.toHaveBeenCalled();
});

// 쓰는 도중 로그아웃이 들어오면, 늦게 끝난 쓰기가 「지웠다」 표식을 걷어 가면 안 된다 —
// 걷어 가면 지우기가 실패했을 때 다음 시작이 앞사람의 사진을 복원한다.
test("쓰는 도중 로그아웃하면 늦게 끝난 쓰기가 삭제 표식을 지우지 않는다", async () => {
  const m = await modules();
  await m.initializeShootSession();
  let finishWrite!: () => void;
  mockWrite.mockImplementationOnce(() => new Promise<void>((resolve) => { finishWrite = resolve; }));
  mockDelete.mockRejectedValueOnce(new Error("blocked"));

  m.useShootSession.getState().setFrameId("classic-4");
  await Promise.resolve();
  await Promise.resolve();
  expect(mockWrite).toHaveBeenCalledTimes(1);

  const clearing = m.clearShootSession();
  finishWrite();
  await clearing;

  expect(localStorage.getItem("harucut:shoot-cleared-at")).not.toBeNull();
  expect(m.useShootPersistence.getState().error).toBe(true);
  expect(mockDelete).toHaveBeenCalledTimes(1);
});

test("쓰기가 끝까지 성공하면 앞서 남은 삭제 표식을 걷는다", async () => {
  const m = await modules();
  await m.initializeShootSession();
  localStorage.setItem("harucut:shoot-cleared-at", "1");
  m.useShootSession.getState().setFrameId("classic-4");
  await m.flushShootSession();
  expect(localStorage.getItem("harucut:shoot-cleared-at")).toBeNull();
});

test("복원을 읽다 실패하면 보관 실패로 표시하되 준비는 끝낸다", async () => {
  mockRead.mockRejectedValue(new Error("촬영 임시 보관소를 열 수 없어요."));
  const m = await modules();
  await m.initializeShootSession();
  expect(m.useShootPersistence.getState()).toEqual({ ready: true, error: true });
  expect(m.useShootSession.getState().shots).toEqual([]);
});
