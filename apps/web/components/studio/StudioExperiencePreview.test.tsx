import { act, fireEvent, render, screen } from "@testing-library/react";
import { StudioExperiencePreview } from "@/components/studio/StudioExperiencePreview";
import { EVENT_PREVIEW_READY, type EventPreviewData } from "@/components/participation/EventPreview";

const data = (name: string): EventPreviewData => ({ name, theme: null, frames: [], consentItems: [] });

afterEach(() => jest.useRealTimers());

it("입력이 멈춘 뒤 한 번만 미리보기에 보내고, 화면 고르기는 바로 보낸다", () => {
  jest.useFakeTimers();
  const { rerender } = render(<StudioExperiencePreview data={data("행")} />);
  const frame = screen.getByTitle("휴대폰 화면 미리보기") as HTMLIFrameElement;
  const post = jest.spyOn(frame.contentWindow!, "postMessage").mockImplementation(() => {});
  act(() => {
    window.dispatchEvent(
      new MessageEvent("message", { origin: window.location.origin, source: frame.contentWindow, data: { type: EVENT_PREVIEW_READY } }),
    );
  });
  post.mockClear();

  rerender(<StudioExperiencePreview data={data("행사")} />);
  rerender(<StudioExperiencePreview data={data("행사 이름")} />);
  expect(post).not.toHaveBeenCalled();
  act(() => jest.advanceTimersByTime(150));
  expect(post).toHaveBeenCalledTimes(1);
  expect(post.mock.calls[0][0]).toMatchObject({ data: { name: "행사 이름" }, screen: "intro" });

  // 내용이 같은 새 객체는 보내지 않는다.
  rerender(<StudioExperiencePreview data={data("행사 이름")} />);
  act(() => jest.advanceTimersByTime(150));
  expect(post).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole("button", { name: "동의" }));
  expect(post).toHaveBeenCalledTimes(2);
});
