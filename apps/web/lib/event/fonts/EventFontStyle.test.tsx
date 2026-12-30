import { render, waitFor } from "@testing-library/react";
import { EventSurface, EventTitle } from "@/components/participation/EventSurface";
import { eventFontRule } from "@/lib/event/fonts/eventFontRule";
import { PAGE_THEME_FONTS } from "@/lib/event/pageTheme";

const loaded: string[] = [];
const mockLoaded = (name: string) => loaded.push(name);
jest.mock("next/font/google", () => {
  const font = (name: string) => () => {
    mockLoaded(name);
    return { className: name, style: { fontFamily: `'${name}'` } };
  };
  return { Nanum_Myeongjo: font("Nanum"), Gowun_Dodum: font("Gowun"), Black_Han_Sans: font("BlackHan") };
});

const surface = (font?: string) => (
  <EventSurface theme={font ? ({ font } as never) : null}>
    <EventTitle>행사</EventTitle>
  </EventSurface>
);

// 셋을 모두 받으면 기본 서체를 쓰는 행사도 글꼴 CSS 를 다 받을 때까지 첫 화면이 막힌다.
it("고른 글꼴만 받아 행사 이름에 입히고, 기본 서체면 아무것도 받지 않는다", async () => {
  const { container, rerender } = render(surface());
  rerender(surface("SYSTEM"));
  rerender(surface("PRETENDARD"));
  rerender(surface("constructor"));
  expect(container.querySelector("style")).toBeNull();
  expect(loaded).toEqual([]);

  rerender(surface("GOWUN_DODUM"));
  // 받는 동안에도 행사 이름은 나와 있다.
  const title = container.querySelector("h1");
  expect(title).toHaveClass("ev-font");
  await waitFor(() => expect(container.querySelector("style")?.textContent).toBe(".ev-font{font-family:'Gowun'}"));
  expect(loaded).toEqual(["Gowun"]);
  // 글꼴이 와도 요소는 그대로다 — 다시 만들면 누르던 단추와 포커스를 잃는다.
  expect(container.querySelector("h1")).toBe(title);
});

it("행사 테마가 고를 수 있는 글꼴은 기본 서체 둘을 빼고 모두 받을 수 있다", async () => {
  for (const font of PAGE_THEME_FONTS.filter((name) => name !== "SYSTEM" && name !== "PRETENDARD")) {
    const { container, unmount } = render(surface(font));
    await waitFor(() => expect(container.querySelector("style")).not.toBeNull());
    unmount();
  }
});

it("한 굵기뿐인 글꼴은 그 굵기로 그린다", () => {
  expect(eventFontRule({ fontFamily: "'A', 'B'", fontWeight: 400, fontStyle: "normal" })).toBe(
    ".ev-font{font-family:'A', 'B';font-weight:400;font-style:normal}",
  );
});
