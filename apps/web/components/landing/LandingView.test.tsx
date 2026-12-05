import { render } from "@testing-library/react";
import { LandingView } from "@/components/landing/LandingView";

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

  expect(redirectIfAuthenticated).toHaveBeenCalledWith("/home");
});
