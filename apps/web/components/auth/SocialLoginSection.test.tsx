import { fireEvent, render, screen } from "@testing-library/react";
import { SocialLoginSection } from "./SocialLoginSection";

let mockGoogleAvailable = true;
let mockAppleAvailable = true;
let mockNeedsUpdate: "google" | "apple" | null = null;
const mockStart = jest.fn();
jest.mock("@/lib/nativeBridge", () => ({
  supportsGoogleLogin: () => mockGoogleAvailable,
  supportsAppleLogin: () => mockAppleAvailable,
  socialLoginNeedingAppUpdate: () => mockNeedsUpdate,
}));
jest.mock("@/lib/authLogin", () => ({ startSocialLogin: (...args: unknown[]) => mockStart(...args) }));

beforeEach(() => { mockGoogleAvailable = true; mockAppleAvailable = true; mockNeedsUpdate = null; mockStart.mockClear(); });

it("일반 웹에서는 구글 로그인을 제공한다", () => {
  render(<SocialLoginSection redirectTo="/create" />);
  fireEvent.click(screen.getByRole("button", { name: /Google/ }));
  expect(mockStart).toHaveBeenCalledWith("google", "/create");
});

it("구글을 시스템 브라우저로 여는 셸에서는 버튼을 보이고 안내를 띄우지 않는다", () => {
  render(<SocialLoginSection />);
  expect(screen.getByRole("button", { name: /Google/ })).toBeInTheDocument();
  expect(screen.queryByText(/앱을 업데이트하면/)).not.toBeInTheDocument();
});

it("일반 웹에서는 Apple 로그인을 제공한다", () => {
  render(<SocialLoginSection redirectTo="/create" />);
  fireEvent.click(screen.getByRole("button", { name: "Apple로 로그인" }));
  expect(mockStart).toHaveBeenCalledWith("apple", "/create");
});

it("iPhone 앱은 Apple 만, 구글은 빼고 안내도 띄우지 않는다", () => {
  mockGoogleAvailable = false;
  render(<SocialLoginSection />);
  expect(screen.getByRole("button", { name: "Apple로 로그인" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Google/ })).not.toBeInTheDocument();
  expect(screen.queryByText(/앱을 업데이트하면/)).not.toBeInTheDocument();
});

it("안드로이드 앱은 구글만, Apple 은 빼고 안내도 띄우지 않는다", () => {
  mockAppleAvailable = false;
  render(<SocialLoginSection />);
  expect(screen.getByRole("button", { name: /Google/ })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Apple/ })).not.toBeInTheDocument();
  expect(screen.queryByText(/앱을 업데이트하면/)).not.toBeInTheDocument();
});

it("옛 안드로이드 셸은 차단될 구글 WebView 로그인을 시작하지 않고 업데이트를 안내한다", () => {
  mockGoogleAvailable = false;
  mockAppleAvailable = false;
  mockNeedsUpdate = "google";
  render(<SocialLoginSection />);
  expect(screen.queryByRole("button", { name: /Google/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Apple/ })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: /카카오/ })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /네이버/ })).toBeInTheDocument();
  expect(screen.getByText(/구글 로그인은 앱을 업데이트하면/)).toBeInTheDocument();
});

it("옛 iPhone 셸은 Apple 업데이트를 안내한다", () => {
  mockGoogleAvailable = false;
  mockAppleAvailable = false;
  mockNeedsUpdate = "apple";
  render(<SocialLoginSection />);
  expect(screen.getByText(/Apple 로그인은 앱을 업데이트하면/)).toBeInTheDocument();
});
