import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { StudioEventCustomers } from "@/components/studio/StudioEventCustomers";

const mockList = jest.fn();
const mockUpdate = jest.fn();
const mockInvite = jest.fn();
const mockInvitations = jest.fn();
const mockRevokeInvitation = jest.fn();

jest.mock("@/lib/studio/accessApi", () => ({
  ...jest.requireActual("@/lib/studio/accessApi"),
  listEventGrants: (...a: unknown[]) => mockList(...a),
  updateEventGrant: (...a: unknown[]) => mockUpdate(...a),
  inviteEventCustomer: (...a: unknown[]) => mockInvite(...a),
  removeEventGrant: jest.fn(),
  listInvitations: (...a: unknown[]) => mockInvitations(...a),
  revokeInvitation: (...a: unknown[]) => mockRevokeInvitation(...a),
}));

const GRANT = { grantId: 3, userId: "u-bride", name: "신부", permissions: ["VIEW_PHOTOS", "DOWNLOAD_PHOTOS"], createdAt: "x" };

beforeEach(() => {
  jest.clearAllMocks();
  mockList.mockResolvedValue([GRANT]);
});

it("권한을 켜면 집합을 통째로 바꿔 보낸다", async () => {
  mockUpdate.mockResolvedValue({ ...GRANT, permissions: ["VIEW_PHOTOS", "DOWNLOAD_PHOTOS", "BULK_DOWNLOAD"] });
  render(<StudioEventCustomers eventId="Ev1" onRemoved={jest.fn()} />);
  const fieldset = await screen.findByRole("group", { name: "신부 권한" });
  await act(async () => {
    fireEvent.click(fieldset.querySelectorAll("input")[2]);
  });
  expect(mockUpdate).toHaveBeenCalledWith("Ev1", 3, ["VIEW_PHOTOS", "DOWNLOAD_PHOTOS", "BULK_DOWNLOAD"]);
});

// 하나도 없으면 회수와 같다 — 그 길은 「권한 회수」로만 둔다.
it("마지막 권한은 끌 수 없다", async () => {
  mockList.mockResolvedValue([{ ...GRANT, permissions: ["VIEW_PHOTOS"] }]);
  render(<StudioEventCustomers eventId="Ev1" onRemoved={jest.fn()} />);
  const fieldset = await screen.findByRole("group", { name: "신부 권한" });
  fireEvent.click(fieldset.querySelectorAll("input")[0]);
  expect(mockUpdate).not.toHaveBeenCalled();
  expect(screen.getByRole("status")).toHaveTextContent("권한은 하나 이상 있어야 해요.");
});

it("고객 초대는 고른 권한과 메모로 링크를 만들어 한 번 보여 준다", async () => {
  mockList.mockResolvedValue([]);
  mockInvite.mockResolvedValue({ invitationId: "Iv1", inviteToken: "tok_customer_abcdefghijklmn", expiresAt: "x" });
  render(<StudioEventCustomers eventId="Ev1" onRemoved={jest.fn()} />);
  fireEvent.change(await screen.findByLabelText("메모 (선택)"), { target: { value: "신랑 측" } });
  fireEvent.click(screen.getByRole("button", { name: "고객 초대 링크 만들기" }));
  await waitFor(() => expect(mockInvite).toHaveBeenCalledWith("Ev1", ["VIEW_PHOTOS", "DOWNLOAD_PHOTOS"], "신랑 측"));
  expect(screen.getByText(`${window.location.origin}/invite#tok_customer_abcdefghijklmn`)).toBeInTheDocument();
});

// 링크를 건네는 일이 곧 사진 전체를 건네는 일이다. 만든 자리에서 그 사실을 말한다.
it("초대 링크를 만들면 이미 찍은 사진까지 모두 본다고 말한다", async () => {
  mockList.mockResolvedValue([]);
  mockInvite.mockResolvedValue({ invitationId: "Iv1", inviteToken: "tok_customer_abcdefghijklmn", expiresAt: "x" });
  render(<StudioEventCustomers eventId="Ev1" onRemoved={jest.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "고객 초대 링크 만들기" }));
  expect(await screen.findByText(/이미 찍은 것까지 모두 봐요/)).toBeInTheDocument();
  expect(screen.queryByRole("checkbox", { name: /이미 찍은/ })).not.toBeInTheDocument();
});

describe("아직 받지 않은 초대", () => {
  const OPEN = { invitationId: "Iv1", kind: "EVENT", status: "OPEN", eventId: "Ev1", note: "신랑 측", permissions: ["VIEW_PHOTOS"], expiresAt: "2027-01-06T10:00:00+09:00" };

  it("이 행사의 고객 초대만 보이고, 확인 뒤 취소한다", async () => {
    mockInvitations.mockResolvedValue([
      OPEN,
      { ...OPEN, invitationId: "Iv2", eventId: "Ev2", note: "다른 행사" },
      { invitationId: "Iv3", kind: "WORKSPACE", status: "OPEN", role: "ADMIN", expiresAt: "x" },
    ]);
    mockRevokeInvitation.mockResolvedValue(undefined);
    render(<StudioEventCustomers eventId="Ev1" invitationsWorkspaceId="Ws1" onRemoved={jest.fn()} />);

    const list = await screen.findByRole("list", { name: "아직 받지 않은 초대" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    expect(list).toHaveTextContent("신랑 측 · 1월 6일까지");

    fireEvent.click(within(list).getByRole("button", { name: "초대 취소" }));
    expect(mockRevokeInvitation).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "초대 취소" }));
    });
    expect(mockRevokeInvitation).toHaveBeenCalledWith("Ws1", "Iv1");
    expect(screen.queryByRole("list", { name: "아직 받지 않은 초대" })).not.toBeInTheDocument();
  });

  it("방금 만든 초대를 취소하면 그 링크도 치운다", async () => {
    mockInvitations.mockResolvedValueOnce([]).mockResolvedValue([OPEN]);
    mockInvite.mockResolvedValue({ invitationId: "Iv1", inviteToken: "tok_customer", expiresAt: "x" });
    mockRevokeInvitation.mockResolvedValue(undefined);
    render(<StudioEventCustomers eventId="Ev1" invitationsWorkspaceId="Ws1" onRemoved={jest.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "고객 초대 링크 만들기" }));
    expect(await screen.findByText(/tok_customer/)).toBeInTheDocument();

    fireEvent.click(await screen.findByRole("button", { name: "초대 취소" }));
    await act(async () => {
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "초대 취소" }));
    });
    expect(screen.queryByText(/tok_customer/)).not.toBeInTheDocument();
  });

  it("볼 수 없는 사람이면 묻지도 않는다", async () => {
    render(<StudioEventCustomers eventId="Ev1" onRemoved={jest.fn()} />);
    await screen.findByRole("group", { name: "신부 권한" });
    expect(mockInvitations).not.toHaveBeenCalled();
  });
});

it("고객 목록을 못 받으면 그 자리에서 다시 받는다", async () => {
  mockList.mockRejectedValueOnce(new Error("down"));
  render(<StudioEventCustomers eventId="Ev1" onRemoved={jest.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "다시 불러오기" }));
  expect(await screen.findByText("신부")).toBeInTheDocument();
});
