/**
 * 마이페이지에서 계정을 건드리는 동작들 — 로그아웃, 비밀번호·닉네임·프로필 이미지 바꾸기.
 *
 * 로그아웃 계열은 순서가 곧 규칙이다: 푸시 해제(쿠키가 있어야 한다) → 서버 세션 끊기 → 이 기기에 남은 것 지우기 → 로그인으로.
 * 서버가 세션을 못 끊었는데 기기만 비우거나, 기기를 안 비우고 로그인으로 보내면 공용 기기에 앞사람 것이 남는다.
 */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import MyPage from "@/app/mypage/page";
import type { UserInfo } from "@/lib/api-types";
import { sentenceText } from "@/tests/sentenceText";

const mockPush = jest.fn();
const mockRefresh = jest.fn();
const mockGetMyUserInfo = jest.fn();
const mockListMyMediaPage = jest.fn();
const mockPatch = jest.fn();
const mockDelete = jest.fn();
const mockClearLocalUserData = jest.fn();
const mockUnregisterPushDevice = jest.fn();
const mockForgetStudioAccess = jest.fn();
const mockUploadProfileImage = jest.fn();
/** 부른 순서. 로그아웃 계열은 순서를 본다. */
let order: string[] = [];

jest.mock("next/navigation", () => ({
  usePathname: () => "/mypage",
  useRouter: () => ({ push: mockPush, replace: jest.fn(), refresh: mockRefresh }),
}));

jest.mock("@/lib/userApi", () => ({
  getMyUserInfo: () => mockGetMyUserInfo(),
  getMySubscription: jest.fn(async () => null),
  getSubscriptionUsage: jest.fn(async () => null),
}));
jest.mock("@/lib/userMediaApi", () => ({ listMyMediaPage: (...args: unknown[]) => mockListMyMediaPage(...args) }));
jest.mock("@/lib/remoteFrameApi", () => ({ listMyFrames: jest.fn(async () => []) }));

// 서버로 나가는 자리만 받는다. 오류 클래스와 그 밖은 실제 모듈 그대로.
jest.mock("@/lib/clientApi", () => ({
  ...jest.requireActual("@/lib/clientApi"),
  clientApi: {
    patch: (...args: unknown[]) => mockPatch(...args),
    delete: (...args: unknown[]) => mockDelete(...args),
  },
}));
jest.mock("@/lib/localUserData", () => ({ clearLocalUserData: () => mockClearLocalUserData() }));
jest.mock("@/lib/pushDevices", () => ({ unregisterPushDevice: () => mockUnregisterPushDevice() }));
jest.mock("@/lib/profileImageApi", () => ({ uploadProfileImage: (file: File) => mockUploadProfileImage(file) }));
jest.mock("@/hooks/useStudioAccess", () => ({
  useStudioAccess: () => false,
  forgetStudioAccess: () => mockForgetStudioAccess(),
}));

jest.mock("@/components/layout/AppNav", () => ({ AppNav: () => null }));
jest.mock("@/components/layout/MobileTabBar", () => ({ MobileTabBar: () => null }));
jest.mock("@/components/terms/TermsConsentPanel", () => ({ TermsConsentPanel: () => null }));
jest.mock("@/components/theme/ColorThemePreferencePanel", () => ({ ColorThemePreferencePanel: () => null }));
jest.mock("@/components/mobile/NativeNotificationSetting", () => ({ NativeNotificationSetting: () => null }));

const { ApiRequestError } = jest.requireActual<typeof import("@/lib/clientApi")>("@/lib/clientApi");
const { UploadValidationError } = jest.requireActual<typeof import("@/lib/presignedUploadApi")>("@/lib/presignedUploadApi");

const USER = {
  id: "Opwxk27uADEJ",
  email: "me@harucut.test",
  username: "하루",
  profileUrl: null,
  loginPlatform: "HARUCUT",
  planTier: "BASIC",
} as unknown as UserInfo;

const OLD_PASSWORD = "harucut-old-1234";
const NEW_PASSWORD = "harucut-new-1234";

async function renderPage() {
  const view = render(<MyPage />);
  await act(async () => {});
  return view;
}

beforeEach(() => {
  jest.clearAllMocks();
  order = [];
  mockGetMyUserInfo.mockResolvedValue(USER);
  mockListMyMediaPage.mockResolvedValue({ items: [], total: 0 });
  mockPatch.mockImplementation(async (path: string) => {
    order.push(`PATCH ${path}`);
  });
  mockDelete.mockImplementation(async (path: string) => {
    order.push(`DELETE ${path}`);
  });
  mockClearLocalUserData.mockImplementation(async () => {
    order.push("clearLocalUserData");
  });
  mockUnregisterPushDevice.mockImplementation(async () => {
    order.push("unregisterPushDevice");
  });
  mockForgetStudioAccess.mockImplementation(() => {
    order.push("forgetStudioAccess");
  });
  mockPush.mockImplementation((href: string) => {
    order.push(`push ${href}`);
  });
  mockUploadProfileImage.mockResolvedValue(undefined);
  // 화면이 실패를 console 에도 남긴다. 테스트 출력의 잡음이라 막는다.
  jest.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("로그아웃", () => {
  it("푸시 해제 → 서버 세션 끊기 → 기기 비우기 → 로그인으로, 이 순서로 한다", async () => {
    await renderPage();

    fireEvent.click(screen.getByRole("button", { name: "로그아웃" }));

    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
    expect(order).toEqual([
      "forgetStudioAccess",
      "unregisterPushDevice",
      "DELETE /api/client/logout",
      "clearLocalUserData",
      "push /login",
    ]);
    expect(mockDelete).toHaveBeenCalledWith("/api/client/logout", { signal: expect.any(AbortSignal) });
  });

  it("서버가 세션을 못 끊으면 기기를 비우지도 로그인으로 보내지도 않고, 실패를 남겨 둔다", async () => {
    mockDelete.mockRejectedValue(new ApiRequestError({ status: 500, code: "GEN-091" }));
    await renderPage();

    fireEvent.click(screen.getByRole("button", { name: "로그아웃" }));

    expect(await screen.findByRole("status")).toHaveTextContent("로그아웃에 실패했어요.");
    expect(mockClearLocalUserData).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
    // 다시 누를 수 있다.
    expect(screen.getByRole("button", { name: "로그아웃" })).toBeEnabled();
  });

  it("도는 동안에는 로그아웃과 탈퇴를 다시 누를 수 없다", async () => {
    let finish!: () => void;
    mockDelete.mockReturnValue(new Promise<void>((resolve) => { finish = resolve; }));
    await renderPage();

    fireEvent.click(screen.getByRole("button", { name: "로그아웃" }));

    await waitFor(() => expect(mockDelete).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("button", { name: "로그아웃 중" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "회원 탈퇴" })).toBeDisabled();

    await act(async () => finish());
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/login"));
  });
});

describe("비밀번호 바꾸기", () => {
  async function submitPasswordChange() {
    await renderPage();
    fireEvent.click(screen.getByRole("button", { name: "비밀번호 변경" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("현재 비밀번호"), { target: { value: OLD_PASSWORD } });
    fireEvent.change(within(dialog).getByLabelText("새 비밀번호"), { target: { value: NEW_PASSWORD } });
    fireEvent.change(within(dialog).getByLabelText("새 비밀번호 확인"), { target: { value: NEW_PASSWORD } });
    fireEvent.click(within(dialog).getByRole("button", { name: "바꾸기" }));
  }

  // 서버는 비밀번호가 바뀌면 이 기기까지 모든 세션을 끊는다 — 「세션 만료」 창이 뜨기 전에 이유를 말하며 로그인으로 보낸다.
  it("바꾸면 세션을 끊고 기기를 비운 뒤, 이유를 들고 로그인으로 보낸다", async () => {
    await submitPasswordChange();

    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
    expect(mockPatch).toHaveBeenCalledWith("/api/client/auth/password/change", {
      oldPassword: OLD_PASSWORD,
      newPassword: NEW_PASSWORD,
    });
    expect(order).toEqual([
      "PATCH /api/client/auth/password/change",
      "forgetStudioAccess",
      "DELETE /api/client/logout",
      "clearLocalUserData",
      "push /login?passwordChanged=1",
    ]);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("바꾼 뒤의 로그아웃 요청이 실패해도 기기를 비우고 로그인으로 보낸다 — 서버는 이미 세션을 끊었다", async () => {
    mockDelete.mockRejectedValue(new ApiRequestError({ status: 401, code: "AUTH-010" }));

    await submitPasswordChange();

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/login?passwordChanged=1"));
    expect(mockClearLocalUserData).toHaveBeenCalledTimes(1);
  });

  it("현재 비밀번호가 틀리면(AUTH-002) 창을 닫지 않고 그 안에서 말하며, 로그아웃하지 않는다", async () => {
    mockPatch.mockRejectedValue(new ApiRequestError({ status: 400, code: "AUTH-002", apiMessage: "wrong" }));

    await submitPasswordChange();

    const dialog = screen.getByRole("dialog");
    expect(await within(dialog).findByText("비밀번호가 올바르지 않아요.")).toBeInTheDocument();
    expect(mockDelete).not.toHaveBeenCalled();
    expect(mockClearLocalUserData).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("모르는 실패는 이 화면의 말로 알린다", async () => {
    mockPatch.mockRejectedValue(new Error("network down"));

    await submitPasswordChange();

    expect(await within(screen.getByRole("dialog")).findByText("비밀번호를 바꾸지 못했어요.")).toBeInTheDocument();
  });
});

describe("닉네임 바꾸기", () => {
  async function submitNickname(next: string) {
    await renderPage();
    fireEvent.click(screen.getByRole("button", { name: "닉네임 바꾸기" }));
    const dialog = screen.getByRole("dialog", { name: "닉네임 바꾸기" });
    fireEvent.change(within(dialog).getByLabelText("닉네임"), { target: { value: next } });
    fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));
  }

  it("바꾸면 창을 닫고 새 이름을 다시 묻지 않고 바로 보여 주며, 알림은 잠깐 떴다 사라진다", async () => {
    jest.useFakeTimers();
    try {
      await submitNickname("  새이름  ");

      expect(await screen.findByRole("status")).toHaveTextContent("닉네임을 바꿨어요.");
      expect(mockPatch).toHaveBeenCalledWith("/api/client/user/username", { username: "새이름" });
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(screen.getByText("새이름")).toBeInTheDocument();
      expect(screen.queryByText("하루")).not.toBeInTheDocument();
      // 내 정보는 처음 한 번만 받았다 — 이름 하나 바꿨다고 화면을 다시 받지 않는다.
      expect(mockGetMyUserInfo).toHaveBeenCalledTimes(1);

      act(() => { jest.advanceTimersByTime(2399); });
      expect(screen.getByRole("status")).toBeInTheDocument();
      act(() => { jest.advanceTimersByTime(1); });
      expect(screen.queryByRole("status")).not.toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });

  it("서버가 거절하면 창을 닫지 않고 그 안에서 말하며, 이름은 그대로다", async () => {
    mockPatch.mockRejectedValue(new Error("network down"));

    await submitNickname("새이름");

    const dialog = screen.getByRole("dialog", { name: "닉네임 바꾸기" });
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("닉네임을 바꾸지 못했어요.");
    expect(screen.getByText("하루")).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("취소하면 실패 문구를 지운다 — 다시 열었을 때 지난 실패가 남아 있지 않다", async () => {
    mockPatch.mockRejectedValue(new Error("network down"));
    await submitNickname("새이름");
    const dialog = screen.getByRole("dialog", { name: "닉네임 바꾸기" });
    await within(dialog).findByRole("alert");

    fireEvent.click(within(dialog).getByRole("button", { name: "취소" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "닉네임 바꾸기" }));
    expect(within(screen.getByRole("dialog", { name: "닉네임 바꾸기" })).queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("프로필 이미지 바꾸기", () => {
  const PHOTO = new File(["x"], "me.png", { type: "image/png" });

  function pick(files: File[]) {
    const input = document.getElementById("mypage-profile-image") as HTMLInputElement;
    fireEvent.change(input, { target: { files } });
    return input;
  }

  it("고르면 바로 올리고, 내 정보를 다시 받아 새 이미지를 보여 준다", async () => {
    const { container } = await renderPage();
    mockGetMyUserInfo.mockResolvedValue({ ...USER, profileUrl: "https://cdn.harucut.test/me.png" });

    pick([PHOTO]);

    expect(await screen.findByText("프로필 이미지를 바꿨어요.")).toBeInTheDocument();
    expect(mockUploadProfileImage).toHaveBeenCalledWith(PHOTO);
    expect(mockGetMyUserInfo).toHaveBeenCalledTimes(2);
    expect(container.querySelector("img")).toHaveAttribute("src", "https://cdn.harucut.test/me.png");
  });

  it("올리는 동안에는 올리는 중이라고 알리고 배지를 다시 누를 수 없다", async () => {
    let finish!: () => void;
    mockUploadProfileImage.mockReturnValue(new Promise<void>((resolve) => { finish = resolve; }));
    await renderPage();

    pick([PHOTO]);

    expect(await screen.findByRole("status", { name: "프로필 이미지 올리는 중" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "프로필 이미지 바꾸기" })).toBeDisabled();

    await act(async () => finish());
    await waitFor(() => expect(screen.getByRole("button", { name: "프로필 이미지 바꾸기" })).toBeEnabled());
  });

  it("고른 파일이 없으면(대화상자 취소) 아무것도 하지 않는다", async () => {
    await renderPage();

    pick([]);
    await act(async () => {});

    expect(mockUploadProfileImage).not.toHaveBeenCalled();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("올리기 전에 우리가 걸러낸 사유는 그 문장 그대로 말한다", async () => {
    mockUploadProfileImage.mockRejectedValue(new UploadValidationError("파일을 선택해 주세요."));
    await renderPage();

    pick([PHOTO]);

    expect(await screen.findByText("파일을 선택해 주세요.")).toBeInTheDocument();
    // 실패는 내 정보를 다시 받지 않는다.
    expect(mockGetMyUserInfo).toHaveBeenCalledTimes(1);
  });

  // S3 PUT 은 fetch 를 직접 불러 ApiRequestError 가 아니다. 영문 원문이 화면에 나가면 안 된다.
  it.each([
    ["오프라인", new TypeError("Failed to fetch")],
    ["S3 거절", new Error("S3 upload failed: 403")],
  ])("%s 은 영문 원문 대신 이 화면의 말로 알리고, 실패 알림은 사라지지 않는다", async (_label, error) => {
    jest.useFakeTimers();
    try {
      mockUploadProfileImage.mockRejectedValue(error);
      await renderPage();

      pick([PHOTO]);

      expect(await screen.findByText("프로필 이미지를 바꾸지 못했어요.")).toBeInTheDocument();
      expect(screen.queryByText(/Failed to fetch|S3 upload failed/)).not.toBeInTheDocument();
      act(() => { jest.advanceTimersByTime(10_000); });
      expect(screen.getByRole("status")).toHaveTextContent("프로필 이미지를 바꾸지 못했어요.");
    } finally {
      jest.useRealTimers();
    }
  });

  it("서버가 코드로 거절하면 그 코드의 문장을 쓴다", async () => {
    mockUploadProfileImage.mockRejectedValue(new ApiRequestError({ status: 500, code: "GEN-091" }));
    await renderPage();

    pick([PHOTO]);

    expect(await screen.findByText(sentenceText("서버에 문제가 생겼어요. 잠시 후 다시 시도해 주세요."))).toBeInTheDocument();
  });
});

describe("기록 통계", () => {
  it("못 받으면 0 이 아니라 못 받았다고 말하고, 「다시 시도」로 다시 받는다", async () => {
    // 전체 장수만 실패한다. 받은 칸(이번 달)은 그대로 보인다.
    mockListMyMediaPage.mockRejectedValueOnce(new Error("network down")).mockResolvedValueOnce({ items: [], total: 7 });
    await renderPage();

    expect(screen.getByText("기록을 불러오지 못했어요.")).toBeInTheDocument();
    expect(screen.getByText("총 기록").previousSibling).toHaveTextContent("—");
    expect(screen.getByText("이번 달").previousSibling).toHaveTextContent("7");

    mockListMyMediaPage.mockImplementation(async (_page, _size, filter) => ({ items: [], total: filter ? 7 : 41 }));
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));

    await waitFor(() => expect(screen.getByText("총 기록").previousSibling).toHaveTextContent("41"));
    expect(screen.queryByText("기록을 불러오지 못했어요.")).not.toBeInTheDocument();
  });
});
