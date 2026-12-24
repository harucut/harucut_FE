import { render, screen } from "@testing-library/react";
import { MarketingCtaBand } from "@/components/layout/MarketingCtaBand";

it("받은 제목을 그대로 제목으로 쓴다", () => {
  render(<MarketingCtaBand title="내 프레임으로 찍어 볼까요?" />);

  expect(screen.getByRole("heading", { level: 2, name: "내 프레임으로 찍어 볼까요?" })).toBeInTheDocument();
});

it("「시작하기」는 로그인 화면으로 간다", () => {
  render(<MarketingCtaBand title="오늘 하루, 네 컷으로 남겨볼까요?" />);

  expect(screen.getByRole("link", { name: "시작하기" })).toHaveAttribute("href", "/login");
  expect(screen.getAllByRole("link")).toHaveLength(1);
});

it("띠는 형광 라임 면에 짙은 글자다", () => {
  render(<MarketingCtaBand title="제목" />);

  const heading = screen.getByRole("heading", { level: 2 });
  expect(heading).toHaveStyle({ color: "#141803" });
  expect(heading.parentElement).toHaveStyle({ background: "#C8F135" });
});
