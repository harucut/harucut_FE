import { clearLocalUserData } from "@/lib/localUserData";
import { useThemeEditorStore } from "@/lib/themeEditorStore";
import { useThemeSession } from "@/lib/themeSessionStore";

const mockClearShootSession = jest.fn();
const mockClearPendingGuestSave = jest.fn();
const mockClearEditorDraft = jest.fn();

jest.mock("@/lib/shootSessionPersistence", () => ({ clearShootSession: () => mockClearShootSession() }));
jest.mock("@/lib/pendingGuestSave", () => ({ clearPendingGuestSave: () => mockClearPendingGuestSave() }));
jest.mock("@/lib/themeEditorDraft", () => ({
  ...jest.requireActual("@/lib/themeEditorDraft"),
  clearEditorDraft: () => mockClearEditorDraft(),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockClearShootSession.mockResolvedValue(undefined);
  mockClearPendingGuestSave.mockResolvedValue(undefined);
});

// 로그아웃·탈퇴 때 공용 기기에 앞사람 것이 남지 않게 하는 한 곳. 넷 중 하나라도 빠지면 다음 사람이 본다.
it("편집기·프레임 선택을 비우고 초안·촬영본·비회원 인계 보관물을 지운다", async () => {
  useThemeSession.getState().setFrameId("classic-4");
  useThemeSession.getState().setRemoteFrameId(7);
  useThemeSession.getState().setWorkspaceContext("Ws1", "/studio");
  const editorReset = jest.spyOn(useThemeEditorStore.getState(), "reset");

  await clearLocalUserData();

  expect(useThemeSession.getState()).toMatchObject({ frameId: null, remoteFrameId: null, workspaceId: null, returnTo: null });
  expect(editorReset).toHaveBeenCalledTimes(1);
  expect(mockClearEditorDraft).toHaveBeenCalledTimes(1);
  expect(mockClearShootSession).toHaveBeenCalledTimes(1);
  expect(mockClearPendingGuestSave).toHaveBeenCalledTimes(1);
});

it("촬영본 지우기가 늦어도 끝날 때까지 기다린다 — 끝나기 전에 로그아웃을 마치지 않는다", async () => {
  let release!: () => void;
  mockClearShootSession.mockReturnValue(new Promise<void>((resolve) => { release = resolve; }));
  let done = false;

  const pending = clearLocalUserData().then(() => { done = true; });
  await Promise.resolve();
  await Promise.resolve();
  expect(done).toBe(false);

  release();
  await pending;
  expect(done).toBe(true);
});

it("보관물 지우기가 실패하면 삼키지 않고 알린다(부른 쪽이 정한다)", async () => {
  mockClearPendingGuestSave.mockRejectedValue(new Error("idb"));
  await expect(clearLocalUserData()).rejects.toThrow("idb");
});
