import { render, screen } from "@testing-library/react";
import PoliciesPage from "@/app/mypage/policies/page";

jest.mock("next/navigation", () => ({
  usePathname: () => "/mypage/policies",
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), refresh: jest.fn() }),
}));
jest.mock("@/components/layout/AppNav", () => ({ AppNav: () => null }));
jest.mock("@/components/layout/MobileTabBar", () => ({ MobileTabBar: () => null }));
jest.mock("@/components/terms/TermsConsentPanel", () => ({
  TermsConsentPanel: () => <p>선택 약관 스위치</p>,
}));

describe("약관 및 정책 페이지", () => {
  it("두 전문으로 가는 줄과 선택 약관 스위치 자리가 있다", () => {
    render(<PoliciesPage />);

    expect(screen.getByRole("heading", { name: "약관 및 정책" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "서비스 이용약관" })).toHaveAttribute("href", "/terms");
    expect(screen.getByRole("link", { name: "개인정보처리방침" })).toHaveAttribute("href", "/privacy");
    expect(screen.getByRole("link", { name: "마이페이지로" })).toHaveAttribute("href", "/mypage");
    expect(screen.getByText("선택 약관 스위치")).toBeInTheDocument();
  });
});
