import { render } from "@testing-library/react";
import { LandingView, resetLandingEntryForTest } from "@/components/landing/LandingView";

const redirectIfAuthenticated = jest.fn();

jest.mock("@/hooks/useRedirectIfAuthenticated", () => ({
  useRedirectIfAuthenticated: (...args: unknown[]) => redirectIfAuthenticated(...args),
}));

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), prefetch: jest.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

// 프록시가 놓친 경우(미리 그려 둔 화면·뒤로 가기·재발급 실패)에도 로그인해 있으면 첫 화면에서 홈으로 간다.
it("로그인해 있으면 「로그인」을 누르지 않아도 첫 화면에서 홈으로 간다", () => {
  render(<LandingView />);

  expect(redirectIfAuthenticated).toHaveBeenCalledWith("/home", undefined, expect.any(Function));
});

// 주소로 새로 연 첫 화면은 프록시가 이미 확인했다 — 로그인하지 않은 방문자마다 서버에 묻지 않는다.
it.each([
  ["주소로 새로 연 첫 화면", { type: "navigate", name: "http://localhost/" }, true],
  ["새로고침", { type: "reload", name: "http://localhost/" }, true],
  ["뒤로 가기로 되살린 화면", { type: "back_forward", name: "http://localhost/" }, false],
  ["미리 그려 둔 화면", { type: "navigate", name: "http://localhost/", activationStart: 120 }, false],
  ["앱 안에서 넘어온 화면", { type: "navigate", name: "http://localhost/home" }, false],
])("%s 은 묻지 않음=%s", (_label, entry, skip) => {
  const original = performance.getEntriesByType;
  performance.getEntriesByType = (() => [entry]) as unknown as typeof performance.getEntriesByType;
  resetLandingEntryForTest();
  try {
    render(<LandingView />);
    const skipCheck = redirectIfAuthenticated.mock.calls.at(-1)?.[2] as () => boolean;
    expect(skipCheck()).toBe(skip);
  } finally {
    performance.getEntriesByType = original;
  }
});

// 첫 화면 → 앱 안에서 다른 화면 → 뒤로 가기로 다시 첫 화면. 내비게이션 기록은 처음 연 「/」 그대로라 그것만 보면 건너뛴다.
it("첫 화면에서 다른 화면에 갔다가 앱 안에서 돌아오면 다시 묻는다", () => {
  const original = performance.getEntriesByType;
  performance.getEntriesByType = (() => [{ type: "navigate", name: "http://localhost/" }]) as unknown as typeof performance.getEntriesByType;
  resetLandingEntryForTest();
  try {
    const first = render(<LandingView />);
    expect((redirectIfAuthenticated.mock.calls.at(-1)?.[2] as () => boolean)()).toBe(true);
    first.unmount();
    render(<LandingView />);
    expect((redirectIfAuthenticated.mock.calls.at(-1)?.[2] as () => boolean)()).toBe(false);
  } finally {
    performance.getEntriesByType = original;
  }
});
