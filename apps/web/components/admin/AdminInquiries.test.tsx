/**
 * 문의 목록 자리의 네 갈래 — 못 받음 · 받는 중 · 비었음 · 목록.
 * 계약·이용권 목록과 같은 자리(AdminListBody)를 쓴다. 갈래마다 무엇이 보이고 무엇이 안 보이는지 못박는다.
 */
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { AdminInquiries } from "@/components/admin/AdminInquiries";
import { ApiRequestError } from "@/lib/clientApi";

const mockList = jest.fn();
const mockUpdate = jest.fn();
jest.mock("@/lib/admin/cmsApi", () => ({
  ...jest.requireActual("@/lib/admin/cmsApi"),
  listInquiries: (...a: unknown[]) => mockList(...a),
  updateInquiry: (...a: unknown[]) => mockUpdate(...a),
}));

const INQUIRY = {
  inquiryId: "Iq1",
  contactName: "김하루",
  email: "haru@example.com",
  organizerType: "BUSINESS",
  channels: "BYOD,BOOTH",
  expectedDate: "2026-12-05",
  expectedCount: 200,
  message: "행사 이름: 2026 여름 팬미팅",
  status: "NEW",
  createdAt: "2026-10-26T01:00:00Z",
};

beforeEach(() => {
  jest.clearAllMocks();
});

it("받는 중에는 「불러오는 중…」만 있다", () => {
  mockList.mockReturnValue(new Promise(() => {}));
  render(<AdminInquiries onStartContract={() => {}} />);

  expect(screen.getByText("불러오는 중…")).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.queryByRole("list")).not.toBeInTheDocument();
});

it("못 받으면 이유를 알리고 목록도 빈 안내도 두지 않는다", async () => {
  mockList.mockRejectedValue(new ApiRequestError({ status: 500, code: "GEN-999", apiMessage: "x" }));
  render(<AdminInquiries onStartContract={() => {}} />);

  expect(await screen.findByRole("alert")).toHaveTextContent("문의를 불러오지 못했어요.");
  expect(screen.queryByText("불러오는 중…")).not.toBeInTheDocument();
  expect(screen.queryByText("아직 문의가 없어요.")).not.toBeInTheDocument();
  expect(screen.queryByRole("list")).not.toBeInTheDocument();
});

it("문의가 하나도 없으면 그렇다고 말한다", async () => {
  mockList.mockResolvedValue([]);
  render(<AdminInquiries onStartContract={() => {}} />);

  expect(await screen.findByText("아직 문의가 없어요.")).toBeInTheDocument();
  expect(screen.queryByText("불러오는 중…")).not.toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.queryByRole("list")).not.toBeInTheDocument();
});

it("문의가 있으면 목록으로 보여 준다", async () => {
  mockList.mockResolvedValue([INQUIRY, { ...INQUIRY, inquiryId: "Iq2", contactName: "박네컷" }]);
  render(<AdminInquiries onStartContract={() => {}} />);

  expect(await screen.findByText("김하루")).toBeInTheDocument();
  expect(screen.getByText("박네컷")).toBeInTheDocument();
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
  expect(screen.queryByText("불러오는 중…")).not.toBeInTheDocument();
  expect(screen.queryByText("아직 문의가 없어요.")).not.toBeInTheDocument();
});

it("못 받으면 그 자리에서 다시 받는다", async () => {
  mockList.mockRejectedValueOnce(new Error("down")).mockResolvedValue([INQUIRY]);
  render(<AdminInquiries onStartContract={() => {}} />);
  fireEvent.click(await screen.findByRole("button", { name: "다시 시도" }));
  expect(await screen.findByText("김하루")).toBeInTheDocument();
});

it("상태를 저장하는 동안 고른 값과 포커스를 지키고, 결과는 그 문의에서 알린다", async () => {
  let release: (value: unknown) => void = () => {};
  mockList.mockResolvedValue([INQUIRY, { ...INQUIRY, inquiryId: "Iq2", contactName: "박네컷" }]);
  mockUpdate.mockImplementation(() => new Promise((resolve) => { release = resolve; }));
  render(<AdminInquiries onStartContract={() => {}} />);
  const row = (await screen.findByText("박네컷")).closest("li")!;
  const select = within(row).getByLabelText("상태");
  select.focus();
  fireEvent.change(select, { target: { value: "QUOTED" } });

  expect(within(row).getByText("저장하는 중…")).toBeInTheDocument();
  expect(select).toHaveValue("QUOTED");
  expect(select).toHaveFocus();
  // 저장 중에 또 고른 것은 보내지 않는다.
  fireEvent.change(select, { target: { value: "LOST" } });
  expect(mockUpdate).toHaveBeenCalledTimes(1);

  await act(async () => release({ ...INQUIRY, inquiryId: "Iq2", contactName: "박네컷", status: "QUOTED" }));
  expect(within(row).getByRole("status")).toHaveTextContent("상태를 저장했어요.");
  expect(select).toHaveFocus();
});

it("메모를 저장하면 사라지는 버튼 대신 메모 칸에 포커스를 돌려준다", async () => {
  mockList.mockResolvedValue([INQUIRY]);
  mockUpdate.mockResolvedValue({ ...INQUIRY, assigneeNote: "견적" });
  render(<AdminInquiries onStartContract={() => {}} />);
  fireEvent.change(await screen.findByLabelText("담당 메모"), { target: { value: "견적" } });
  const save = screen.getByRole("button", { name: "메모 저장" });
  save.focus();
  await act(async () => {
    fireEvent.click(save);
  });
  expect(screen.queryByRole("button", { name: "메모 저장" })).not.toBeInTheDocument();
  expect(screen.getByLabelText("담당 메모")).toHaveFocus();
});

it("상태로 거른다. 상태가 한 가지뿐이면 거르는 칸을 두지 않는다", async () => {
  mockList.mockResolvedValue([INQUIRY, { ...INQUIRY, inquiryId: "Iq2", contactName: "박네컷", status: "WON" }]);
  const { unmount } = render(<AdminInquiries onStartContract={() => {}} />);
  fireEvent.change(await screen.findByLabelText("상태로 거르기"), { target: { value: "WON" } });
  expect(screen.getByText("박네컷")).toBeInTheDocument();
  expect(screen.queryByText("김하루")).not.toBeInTheDocument();
  unmount();

  mockList.mockResolvedValue([INQUIRY]);
  render(<AdminInquiries onStartContract={() => {}} />);
  await screen.findByText("김하루");
  expect(screen.queryByLabelText("상태로 거르기")).not.toBeInTheDocument();
});
