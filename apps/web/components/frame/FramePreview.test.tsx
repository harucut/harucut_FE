import { render } from "@testing-library/react";
import { FramePreview } from "@/components/frame/FramePreview";
import type { ThemeExportJson } from "@/lib/types/themeEditor";

// 오버레이 렌더 유무 확인용 최소 테마 데이터
const theme: ThemeExportJson = {
  frameId: "classic-4",
  components: [
    {
      id: "st-1",
      type: "STICKER",
      source: "/stickers/sticker-001.png",
      x: 10,
      y: 10,
      width: 100,
      height: 100,
      scale: 1,
      rotation: 0,
      zIndex: 1,
      styleJson: { opacity: 1 },
    },
  ],
};

describe("FramePreview", () => {
  // 현재 frameId와 테마의 frameId가 같으면 오버레이(SVG)가 보여야 합니다.
  it("renders overlay when theme frame matches current frame", () => {
    const { container } = render(
      <FramePreview
        frameId="classic-4"
        theme={theme}
        media={[null, null, null, null]}
      />,
    );

    expect(container.querySelector("svg")).toBeTruthy();
  });

  // frameId가 다르면 오버레이를 렌더하지 않아야 합니다.
  it("does not render overlay when theme frame does not match", () => {
    const { container } = render(
      <FramePreview
        frameId="wide-4"
        theme={theme}
        media={[null, null, null, null]}
      />,
    );

    expect(container.querySelector("svg")).toBeNull();
  });
});


// 자유 사진 칸(P5) — 칸마다 회전·모양을 그리고, 사진은 그 칸의 shotIndex 번째를 넣는다.
it("자유 칸이면 칸의 회전·모양과 사진 순서를 따른다", () => {
  const cells = [0, 1, 2, 3].map((i) => ({
    x: 150,
    y: 200 + i * 1280,
    width: 1700,
    height: 1200,
    rotation: i === 0 ? 10 : 0,
    shape: i === 1 ? ({ type: "ELLIPSE" } as const) : ({ type: "RECT", cornerRadius: 0 } as const),
    shotIndex: [3, 2, 1, 0][i],
  }));
  const { container } = render(
    <FramePreview
      frameId="classic-4"
      theme={{ ...theme, cells }}
      images={["/a.png", "/b.png", "/c.png", "/d.png"]}
    />,
  );
  const imgs = Array.from(container.querySelectorAll("img"));
  expect(imgs.map((img) => img.getAttribute("src"))).toEqual(["/d.png", "/c.png", "/b.png", "/a.png"]);
  expect(imgs[0].style.transform).toBe("rotate(10deg)");
  expect(imgs[1].style.borderRadius).toBe("50%");
  // Codex #567: 회전한 칸이 프레임 밖으로 나오지 않게 경계에서 자른다(저장 미리보기 PNG 와 같게).
  expect(container.firstElementChild).toHaveClass("overflow-hidden");
});

it("고정 레이아웃이면 바깥 상자를 자르지 않는다(예전 그대로)", () => {
  const { container } = render(<FramePreview frameId="classic-4" images={["/a.png"]} />);
  expect(container.firstElementChild).not.toHaveClass("overflow-hidden");
});

/*
  사진 고르기에서는 칸마다 다른 색과 번호를 그린다(2026-11-14). 예전에는 빈 칸이 진회색이라 어두운
  프레임 위에서 보이지 않았고, 다음 사진이 어느 칸에 들어갈지 알 수 없었다.
*/
describe("칸 표시(markSlots)", () => {
  it("빈 칸은 칸 색으로 옅게 칠하고 번호를 쓰고, 찬 칸은 그 색 테두리와 번호를 단다", () => {
    const { container } = render(
      <FramePreview frameId="classic-4" media={[{ src: "/one.png" }, null, null, null]} markSlots />,
    );

    const text = container.textContent ?? "";
    for (const number of ["1", "2", "3", "4"]) expect(text).toContain(number);

    const empty = Array.from(container.querySelectorAll<HTMLElement>("div.border-dashed"));
    expect(empty).toHaveLength(3);
    // 칸마다 색이 다르다.
    expect(new Set(empty.map((node) => node.style.borderColor)).size).toBe(3);

    const filledFrame = container.querySelector<HTMLElement>("span[aria-hidden].z-10");
    expect(filledFrame?.style.boxShadow).toContain("inset");
  });

  it("다른 곳의 미리보기는 칸 표시 없이 예전 그대로다", () => {
    const { container } = render(<FramePreview frameId="classic-4" media={[null, null, null, null]} />);
    expect(container.querySelectorAll("div.border-dashed")).toHaveLength(0);
    expect(container.textContent).toBe("");
  });
});

/*
  크기 맞춤. 기본은 프레임 종류가 정한 쪽(가로 4컷만 너비, 나머지는 높이)을 채운다.
  `fit="height"` 는 종류와 상관없이 부모의 높이를 채우고 너비는 비율이 정한다 — 무대에 여러 종류를 같은 키로 세울 때 쓴다.
  예전에는 호출부가 `h-full!`·`w-auto!` 를 className 으로 넘겨 기본값을 덮어썼다.
*/
describe("FramePreview 크기 맞춤", () => {
  const BASE = "relative rounded-lg border bg-zinc-900/80 p-2";
  const classesOf = (el: Element | null) => (el?.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);

  it.each([
    ["classic-4", "h-full"],
    ["grid-4", "h-full"],
    ["polaroid-4", "h-full"],
    ["wide-4", "w-full"],
  ] as const)("기본: %s 는 %s", (frameId, full) => {
    const { container } = render(<FramePreview frameId={frameId} />);

    expect(classesOf(container.firstElementChild)).toEqual([...BASE.split(" "), full]);
  });

  it.each(["classic-4", "grid-4", "polaroid-4", "wide-4"] as const)('fit="height": %s 도 높이를 채우고 너비는 비율이 정한다', (frameId) => {
    const { container } = render(<FramePreview frameId={frameId} fit="height" />);

    const classes = classesOf(container.firstElementChild);
    expect(classes).toEqual([...BASE.split(" "), "h-full", "w-auto"]);
    // 너비를 채우는 클래스가 같이 남으면 스타일시트 순서에 따라 어느 쪽이 이길지 달라진다.
    expect(classes).not.toContain("w-full");
  });

  it("호출부가 준 다른 클래스는 맞춤 뒤에 그대로 붙는다", () => {
    const { container } = render(<FramePreview frameId="grid-4" fit="height" className="border-0! shadow-xl" />);

    expect(classesOf(container.firstElementChild)).toEqual([...BASE.split(" "), "h-full", "w-auto", "border-0!", "shadow-xl"]);
  });

  it("자유 칸 프레임은 맞춤과 상관없이 경계에서 자른다", () => {
    const cells = [0, 1, 2, 3].map((shotIndex) => ({ x: 10, y: 10 + shotIndex * 100, width: 80, height: 80, rotation: 0, shotIndex, shape: { type: "RECT" as const, cornerRadius: 0 } }));
    const { container } = render(<FramePreview frameId="grid-4" fit="height" theme={{ frameId: "grid-4", components: [], cells } as never} />);

    expect(classesOf(container.firstElementChild)).toEqual([...BASE.split(" "), "overflow-hidden", "h-full", "w-auto"]);
  });
});
