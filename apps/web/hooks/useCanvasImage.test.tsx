import { act, renderHook } from "@testing-library/react";
import { useCanvasImage } from "@/hooks/useCanvasImage";

class FakeImage {
  static made: FakeImage[] = [];
  src = "";
  crossOrigin: string | null = null;
  onload: (() => void) | null = null;
  decode = jest.fn(() => Promise.resolve());
  constructor() {
    FakeImage.made.push(this);
  }
}

describe("useCanvasImage", () => {
  const original = global.Image;
  beforeEach(() => {
    FakeImage.made = [];
    global.Image = FakeImage as unknown as typeof Image;
  });
  afterEach(() => {
    global.Image = original;
  });

  it("풀고 나서 돌려주고, 캔버스를 내보낼 수 있게 anonymous 로 받는다", async () => {
    const { result } = renderHook(() => useCanvasImage("a.png"));
    expect(result.current).toBeNull();
    const [image] = FakeImage.made;
    expect(image.crossOrigin).toBe("anonymous");
    await act(async () => image.onload?.());
    expect(result.current).toBe(image);
  });

  it("풀기에 실패해도 그림은 돌려준다", async () => {
    const { result } = renderHook(() => useCanvasImage("a.png"));
    const [image] = FakeImage.made;
    image.decode.mockRejectedValue(new Error("decode"));
    await act(async () => image.onload?.());
    expect(result.current).toBe(image);
  });

  it("주소가 바뀌면 옛 그림을 바로 거두고, 늦게 온 옛 그림은 버린다", async () => {
    const { result, rerender } = renderHook(({ src }) => useCanvasImage(src), { initialProps: { src: "a.png" } });
    const [first] = FakeImage.made;
    const lateLoad = first.onload;
    rerender({ src: "b.png" });
    expect(result.current).toBeNull();
    await act(async () => lateLoad?.());
    expect(result.current).toBeNull();
    const second = FakeImage.made[1];
    await act(async () => second.onload?.());
    expect(result.current).toBe(second);
  });
});
