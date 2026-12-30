import { renderHook, waitFor } from "@testing-library/react";
import { useRedirectIfAuthenticated } from "./useRedirectIfAuthenticated";

const mockReplace = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace }),
}));

const mockReissue = jest.fn();
jest.mock("@/lib/clientApi", () => ({
  reissueAccessToken: () => mockReissue(),
}));

function sessionAnswer(body: Record<string, unknown>) {
  return Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as Response);
}

describe("useRedirectIfAuthenticated", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    mockReplace.mockReset();
    mockReissue.mockReset();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("access 가 만료됐어도 refresh 가 남아 있으면 재발급하고 보낸다", async () => {
    global.fetch = jest
      .fn()
      .mockReturnValueOnce(sessionAnswer({ authenticated: false, userStatus: null, canRefresh: true }))
      .mockReturnValueOnce(sessionAnswer({ authenticated: true, userStatus: "ACTIVE", canRefresh: false }));
    mockReissue.mockResolvedValue("ok");

    renderHook(() => useRedirectIfAuthenticated("/history"));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/history"));
    expect(mockReissue).toHaveBeenCalledTimes(1);
  });

  it("묻지 않기로 한 화면은 세션을 묻지 않는다", async () => {
    global.fetch = jest.fn();

    renderHook(() => useRedirectIfAuthenticated("/home", undefined, () => true));

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(global.fetch).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("재발급이 안 되면 로그인 화면에 남는다", async () => {
    global.fetch = jest
      .fn()
      .mockReturnValueOnce(sessionAnswer({ authenticated: false, userStatus: null, canRefresh: true }));
    mockReissue.mockResolvedValue("expired");

    renderHook(() => useRedirectIfAuthenticated("/home"));

    await waitFor(() => expect(mockReissue).toHaveBeenCalledTimes(1));
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("refresh 가 없으면 재발급을 부르지 않는다", async () => {
    global.fetch = jest
      .fn()
      .mockReturnValueOnce(sessionAnswer({ authenticated: false, userStatus: null, canRefresh: false }));

    renderHook(() => useRedirectIfAuthenticated("/home"));

    await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(1));
    expect(mockReissue).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("탈퇴 요청 계정은 재발급하지 않고 상태를 넘긴다", async () => {
    const onUnusable = jest.fn();
    global.fetch = jest
      .fn()
      .mockReturnValueOnce(sessionAnswer({ authenticated: false, userStatus: "DELETED_REQUESTED", canRefresh: false }));

    renderHook(() => useRedirectIfAuthenticated("/home", onUnusable));

    await waitFor(() => expect(onUnusable).toHaveBeenCalledWith("DELETED_REQUESTED"));
    expect(mockReissue).not.toHaveBeenCalled();
  });

  it("이미 로그인돼 있으면 재발급 없이 바로 보낸다 — 목적지를 안 주면 /home", async () => {
    global.fetch = jest.fn().mockReturnValueOnce(sessionAnswer({ authenticated: true, userStatus: "ACTIVE", canRefresh: true }));

    renderHook(() => useRedirectIfAuthenticated());

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/home"));
    expect(global.fetch).toHaveBeenCalledWith("/api/auth/session", { method: "GET", credentials: "include", cache: "no-store" });
    expect(mockReissue).not.toHaveBeenCalled();
  });

  it("세션 조회가 실패 응답이면 아무것도 하지 않고 로그인 화면에 남는다", async () => {
    const onUnusable = jest.fn();
    global.fetch = jest.fn().mockResolvedValueOnce({ ok: false, status: 500 } as Response);

    renderHook(() => useRedirectIfAuthenticated("/home", onUnusable));

    await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mockReissue).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
    expect(onUnusable).not.toHaveBeenCalled();
  });

  it("네트워크가 끊겨 있으면 기록만 남기고 로그인 화면에 남는다", async () => {
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    global.fetch = jest.fn().mockRejectedValueOnce(new TypeError("Failed to fetch"));

    renderHook(() => useRedirectIfAuthenticated("/home"));

    await waitFor(() => expect(errorSpy).toHaveBeenCalledWith("Failed to verify auth session", expect.any(TypeError)));
    expect(mockReplace).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("재발급은 됐는데 다시 물은 세션 조회가 실패하면 보내지 않는다", async () => {
    global.fetch = jest
      .fn()
      .mockReturnValueOnce(sessionAnswer({ authenticated: false, userStatus: null, canRefresh: true }))
      .mockResolvedValueOnce({ ok: false, status: 503 } as Response);
    mockReissue.mockResolvedValue("ok");

    renderHook(() => useRedirectIfAuthenticated("/home"));

    await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(2));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("재발급 뒤 다시 물으니 쓸 수 없는 계정이면 보내지 않고 상태를 넘긴다", async () => {
    const onUnusable = jest.fn();
    global.fetch = jest
      .fn()
      .mockReturnValueOnce(sessionAnswer({ authenticated: false, userStatus: null, canRefresh: true }))
      .mockReturnValueOnce(sessionAnswer({ authenticated: false, userStatus: "DELETED_REQUESTED", canRefresh: false }));
    mockReissue.mockResolvedValue("ok");

    renderHook(() => useRedirectIfAuthenticated("/home", onUnusable));

    await waitFor(() => expect(onUnusable).toHaveBeenCalledWith("DELETED_REQUESTED"));
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("답이 오기 전에 화면을 떠났으면 뒤늦은 답으로 보내지 않는다", async () => {
    let answer!: (value: Response) => void;
    global.fetch = jest.fn().mockReturnValueOnce(new Promise<Response>((resolve) => { answer = resolve; }));

    const { unmount } = renderHook(() => useRedirectIfAuthenticated("/home"));
    unmount();
    answer({ ok: true, json: () => Promise.resolve({ authenticated: true }) } as Response);

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("재발급을 기다리는 사이 화면을 떠났으면 세션을 다시 묻지 않는다", async () => {
    let finishReissue!: (value: string) => void;
    mockReissue.mockReturnValue(new Promise<string>((resolve) => { finishReissue = resolve; }));
    global.fetch = jest.fn().mockReturnValueOnce(sessionAnswer({ authenticated: false, userStatus: null, canRefresh: true }));

    const { unmount } = renderHook(() => useRedirectIfAuthenticated("/home"));
    await waitFor(() => expect(mockReissue).toHaveBeenCalledTimes(1));
    unmount();
    finishReissue("ok");

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();
  });
});
