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
});
