/**
 * 문의 목록 자리의 네 갈래 — 못 받음 · 받는 중 · 비었음 · 목록.
 * 계약·이용권 목록과 같은 자리(AdminListBody)를 쓴다. 갈래마다 무엇이 보이고 무엇이 안 보이는지 못박는다.
 */
import { render, screen } from "@testing-library/react";
import { AdminInquiries } from "@/components/admin/AdminInquiries";
import { ApiRequestError } from "@/lib/clientApi";

const mockList = jest.fn();
jest.mock("@/lib/admin/cmsApi", () => ({
  ...jest.requireActual("@/lib/admin/cmsApi"),
  listInquiries: (...a: unknown[]) => mockList(...a),
  updateInquiry: jest.fn(),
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
