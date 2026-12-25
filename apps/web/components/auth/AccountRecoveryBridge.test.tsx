/**
 * 계정이 막힌 채로 보호 화면에서 API 를 불렀을 때 어디로 보내는가.
 *
 * 탈퇴요청(403 GEN-021 뒤 상태 확인)은 로그인 화면으로 — 거기서 탈퇴 취소를 묻는다. 로그아웃시키지 않는다.
 * 정지(403 AUTH-042)는 마이페이지로 — 거기서 로그아웃과 탈퇴만 한다.
 * 코드를 받아 핸들러를 부르는 쪽은 lib/clientApi.test.ts 가 본다. 여기서는 핸들러가 하는 일을 본다.
 */
import { render } from "@testing-library/react";
import { AccountRecoveryBridge } from "@/components/auth/AccountRecoveryBridge";

const mockReplace = jest.fn();
const mockPush = jest.fn();
let mockPathname = "/history";
/** 브리지가 clientApi 에 등록한 핸들러. 테스트가 직접 부른다. */
let deletionHandler: (() => void) | null = null;
let blockedHandler: (() => void) | null = null;
const mockRegisterDeletion = jest.fn((handler: (() => void) | null) => {
  deletionHandler = handler;
});
const mockRegisterBlocked = jest.fn((handler: (() => void) | null) => {
  blockedHandler = handler;
});

jest.mock("next/navigation", () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
}));

jest.mock("@/lib/clientApi", () => ({
  registerDeletionRequestedHandler: (handler: (() => void) | null) => mockRegisterDeletion(handler),
  registerAccountBlockedHandler: (handler: (() => void) | null) => mockRegisterBlocked(handler),
}));

// 개발 우회가 켜진 머신(.env.local)에서도 같은 것을 보게 값을 고정한다. 마지막 시험만 켠다.
let mockBypass = false;
jest.mock("@/lib/devAuthBypass", () => ({
  get DEV_AUTH_BYPASS() {
    return mockBypass;
  },
}));

function mountAt(pathname: string, search = "") {
  mockPathname = pathname;
  window.history.replaceState({}, "", `${pathname}${search}`);
  return render(<AccountRecoveryBridge />);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockBypass = false;
  deletionHandler = null;
  blockedHandler = null;
});

afterAll(() => {
  window.history.replaceState({}, "", "/");
});

it("아무것도 그리지 않는다", () => {
  const { container } = mountAt("/history");
  expect(container).toBeEmptyDOMElement();
});

describe("탈퇴요청 계정", () => {
  it("보호 화면이면 돌아올 주소를 쿼리까지 들려 로그인 화면으로 바꿔 보낸다(reauth=1)", () => {
    mountAt("/history", "?month=2026-12&q=a b");

    deletionHandler?.();

    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith("/login?reauth=1&redirectTo=%2Fhistory%3Fmonth%3D2026-12%26q%3Da%2520b");
    // 뒤로 가기에 막힌 화면을 남기지 않는다.
    expect(mockPush).not.toHaveBeenCalled();
  });

  it.each(["/home", "/create/result", "/theme", "/mypage"])("보호 화면 %s 에서도 같다", (pathname) => {
    mountAt(pathname);

    deletionHandler?.();

    expect(mockReplace).toHaveBeenCalledWith(`/login?reauth=1&redirectTo=${encodeURIComponent(pathname)}`);
  });

  // 공개 화면은 막힌 API 가 없어도 뜬다. 거기서 로그인으로 끌고 가면 읽던 화면을 잃는다.
  it.each(["/", "/login", "/pricing", "/terms"])("공개 화면 %s 에서는 보내지 않는다", (pathname) => {
    mountAt(pathname);

    deletionHandler?.();

    expect(mockReplace).not.toHaveBeenCalled();
  });
});

describe("정지 계정", () => {
  it.each(["/home", "/history", "/create/result", "/studio", "/"])("%s 에서는 마이페이지로 바꿔 보낸다", (pathname) => {
    mountAt(pathname);

    blockedHandler?.();

    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith("/mypage");
  });

  // 이미 그 자리다. 또 보내면 마이페이지가 자기 자신으로 돌고 돈다.
  it.each(["/mypage", "/mypage/policies"])("이미 %s 면 보내지 않는다", (pathname) => {
    mountAt(pathname);

    blockedHandler?.();

    expect(mockReplace).not.toHaveBeenCalled();
  });
});

describe("등록과 해제", () => {
  it("화면이 바뀌면 그 화면 기준으로 다시 판정한다", () => {
    const view = mountAt("/pricing");
    deletionHandler?.();
    expect(mockReplace).not.toHaveBeenCalled();

    mockPathname = "/history";
    window.history.replaceState({}, "", "/history");
    view.rerender(<AccountRecoveryBridge />);
    deletionHandler?.();

    expect(mockReplace).toHaveBeenCalledWith("/login?reauth=1&redirectTo=%2Fhistory");
  });

  it("떠날 때 두 핸들러를 모두 뗀다 — 없는 화면의 라우터를 부르지 않게", () => {
    const view = mountAt("/history");
    expect(deletionHandler).toEqual(expect.any(Function));
    expect(blockedHandler).toEqual(expect.any(Function));

    view.unmount();

    expect(mockRegisterDeletion).toHaveBeenLastCalledWith(null);
    expect(mockRegisterBlocked).toHaveBeenLastCalledWith(null);
    expect(deletionHandler).toBeNull();
    expect(blockedHandler).toBeNull();
  });
});

describe("개발 우회가 켜져 있으면", () => {
  afterEach(() => {
    mockBypass = false;
  });

  it("핸들러를 등록하지 않는다", () => {
    mockBypass = true;

    mountAt("/history");

    expect(mockRegisterDeletion).not.toHaveBeenCalled();
    expect(mockRegisterBlocked).not.toHaveBeenCalled();
  });
});
