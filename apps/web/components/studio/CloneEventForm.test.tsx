import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CloneEventForm } from "@/components/studio/CloneEventForm";

const mockClone = jest.fn();
jest.mock("@/lib/studio/photosApi", () => ({ cloneEvent: (...a: unknown[]) => mockClone(...a) }));

it("새 주소 규칙에 맞아야 복제하고, 만든 행사를 넘긴다", async () => {
  const onCloned = jest.fn();
  mockClone.mockResolvedValue({ eventId: "Ev2" });
  render(<CloneEventForm eventId="Ev1" sourceName="결혼식" onCancel={jest.fn()} onCloned={onCloned} />);

  fireEvent.change(screen.getByLabelText("새 참가 주소"), { target: { value: "ab" } });
  expect(screen.getByRole("button", { name: "복제하기" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("새 참가 주소"), { target: { value: "Wedding-1103" } });
  fireEvent.click(screen.getByRole("button", { name: "복제하기" }));

  await waitFor(() => expect(mockClone).toHaveBeenCalledWith("Ev1", "결혼식 복사본", "wedding-1103"));
  expect(onCloned).toHaveBeenCalledWith({ eventId: "Ev2" });
});

// 새 이름은 폼이 짓는다 — 부르는 화면 두 곳(행사 목록·행사 화면)이 같은 식을 따로 적지 않는다.
it.each([
  ["결혼식", "결혼식 복사본"],
  [null, "행사 복사본"],
  [undefined, "행사 복사본"],
  // 빈 이름은 서버가 준 값이다 — `??` 는 빈 글자를 그대로 둔다(옮기기 전 호출부와 같다).
  ["", " 복사본"],
])("원본 이름 %p 이면 새 이름 칸은 %p 로 시작한다", (sourceName, expected) => {
  render(<CloneEventForm eventId="Ev1" sourceName={sourceName} onCancel={jest.fn()} onCloned={jest.fn()} />);

  expect(screen.getByLabelText("새 행사 이름")).toHaveValue(expected);
});

it("고친 이름은 앞뒤 빈칸을 떼고 보낸다", async () => {
  mockClone.mockResolvedValue({ eventId: "Ev3" });
  render(<CloneEventForm eventId="Ev1" sourceName="결혼식" onCancel={jest.fn()} onCloned={jest.fn()} />);

  fireEvent.change(screen.getByLabelText("새 행사 이름"), { target: { value: "  돌잔치  " } });
  fireEvent.change(screen.getByLabelText("새 참가 주소"), { target: { value: "dol-1103" } });
  fireEvent.click(screen.getByRole("button", { name: "복제하기" }));

  await waitFor(() => expect(mockClone).toHaveBeenCalledWith("Ev1", "돌잔치", "dol-1103"));
});
