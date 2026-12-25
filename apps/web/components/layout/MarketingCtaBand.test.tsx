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

/*
  좁은 화면(폰)에서는 띠의 안쪽 여백과 제목 글자를 같이 줄인다. 좌우 40px 여백에 30px 글자면 320px 폭에서
  제목이 세 줄로 접혔다. 값은 랜딩 띠가 쓰던 것이고, 이제 세 화면(/ · /features · /frame-maker)이 같이 쓴다.
*/
describe("좁은 화면 값", () => {
  const classesOf = (el: Element | null | undefined) => (el?.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);

  it("띠의 안쪽 여백은 좁을 때 24·32px, sm 부터 40·36px 다", () => {
    render(<MarketingCtaBand title="제목" />);

    const band = classesOf(screen.getByRole("heading", { level: 2 }).parentElement);
    expect(band).toEqual(expect.arrayContaining(["px-6", "py-8", "sm:px-10", "sm:py-9"]));
    // 예전의 고정값이 접두사 없이 남아 있으면 좁은 화면 값과 부딪힌다.
    expect(band).not.toContain("px-10");
    expect(band).not.toContain("py-9");
  });

  it("제목은 좁을 때 24px, sm 부터 30px 다", () => {
    render(<MarketingCtaBand title="제목" />);

    const heading = classesOf(screen.getByRole("heading", { level: 2 }));
    expect(heading).toEqual(expect.arrayContaining(["text-[24px]", "sm:text-[30px]"]));
    expect(heading).not.toContain("text-[30px]");
  });

  it("위 여백은 기본 56px, 앞 구획이 이미 여백을 가진 화면(랜딩)은 20px 다", () => {
    const { rerender } = render(<MarketingCtaBand title="제목" />);
    const section = () => classesOf(screen.getByRole("heading", { level: 2 }).closest("section"));

    expect(section()).toContain("pt-14");
    expect(section()).not.toContain("pt-5");

    rerender(<MarketingCtaBand title="제목" tightTop />);
    expect(section()).toContain("pt-5");
    expect(section()).not.toContain("pt-14");
  });
});
