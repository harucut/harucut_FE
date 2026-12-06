import { act, fireEvent, render } from "@testing-library/react";
import { FramePicker } from "@/components/frame/FramePicker";
import { FRAME_CONFIGS } from "@/constants/frames";

jest.mock("@/components/frame/FramePreview", () => ({
  FramePreview: () => null,
}));

const CARD = 200;

function carousel(container: HTMLElement) {
  const scroller = container.querySelector<HTMLDivElement>(".snap-x")!;
  Object.defineProperty(scroller, "clientWidth", { configurable: true, value: CARD });
  const cards = Array.from(scroller.querySelectorAll<HTMLButtonElement>("button"));
  cards.forEach((card, index) => {
    Object.defineProperty(card, "offsetLeft", { configurable: true, value: index * CARD });
    Object.defineProperty(card, "offsetWidth", { configurable: true, value: CARD });
  });
  return { scroller, cards };
}

afterEach(() => jest.useRealTimers());

// 넘긴 뒤 한 박자 늦게 색이 바뀌면 어색하다(2026-12-05). 진하게 보이는 것은 밀면서 바로, 고르기는 멈춘 뒤에.
it("옆으로 밀면 가운데 온 카드가 손을 떼기 전에 바로 진해지고, 멈춘 뒤에 골라진다", () => {
  jest.useFakeTimers();
  const onChangeSelected = jest.fn();
  const { container } = render(<FramePicker selectedFrameId={FRAME_CONFIGS[0].id} onChangeSelected={onChangeSelected} />);
  const { scroller, cards } = carousel(container);

  scroller.scrollLeft = CARD;
  fireEvent.scroll(scroller);

  expect(cards[1]).toHaveAttribute("aria-pressed", "true");
  expect(cards[0]).toHaveAttribute("aria-pressed", "false");
  expect(onChangeSelected).not.toHaveBeenCalled();

  act(() => jest.advanceTimersByTime(200));
  expect(onChangeSelected).toHaveBeenCalledWith(FRAME_CONFIGS[1].id);
});

it("밀던 중에 다른 곳에서 선택이 바뀌면 그 선택을 보인다", () => {
  const { container, rerender } = render(<FramePicker selectedFrameId={FRAME_CONFIGS[0].id} onChangeSelected={jest.fn()} />);
  const { scroller, cards } = carousel(container);

  scroller.scrollLeft = CARD;
  fireEvent.scroll(scroller);
  rerender(<FramePicker selectedFrameId={FRAME_CONFIGS[2].id} onChangeSelected={jest.fn()} />);

  expect(cards[2]).toHaveAttribute("aria-pressed", "true");
  expect(cards[1]).toHaveAttribute("aria-pressed", "false");
});
