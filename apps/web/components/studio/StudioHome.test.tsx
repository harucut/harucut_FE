import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { StudioHome } from "@/components/studio/StudioHome";

const mockReplace = jest.fn();
const mockPush = jest.fn();
let mockQuery = "";
const mockListWorkspaces = jest.fn();
const mockCreateWorkspace = jest.fn();
const mockListEvents = jest.fn();
const mockCreateEvent = jest.fn();

jest.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace, push: mockPush }),
  useSearchParams: () => new URLSearchParams(mockQuery),
}));
jest.mock("@/components/layout/AppNav", () => ({ AppNav: () => null }));
const mockListMyEvents = jest.fn();
jest.mock("@/lib/studio/accessApi", () => ({
  ...jest.requireActual("@/lib/studio/accessApi"),
  listMyEvents: () => mockListMyEvents(),
  listMembers: () => mockListMembers(),
  listInvitations: async () => [],
  inviteMember: (...a: unknown[]) => mockInvite(...a),
  removeMember: (...a: unknown[]) => mockRemoveMember(...a),
}));
const mockListMembers = jest.fn();
const mockInvite = jest.fn();
const mockRemoveMember = jest.fn();
jest.mock("@/lib/userApi", () => ({ getMyUserInfo: async () => ({ id: "u-me" }) }));
jest.mock("@/lib/studio/projectsApi", () => ({
  ...jest.requireActual("@/lib/studio/projectsApi"),
  listProjects: async () => [],
  getWorkspaceBrandDefaults: async () => ({}),
}));
jest.mock("@/lib/studio/usageApi", () => ({ getEventUsage: async () => ({ composeQuota: 0, used: 0, reserved: 0, remaining: 0 }) }));
jest.mock("@/lib/studio/studioApi", () => ({
  listWorkspaces: () => mockListWorkspaces(),
  createWorkspace: (...args: unknown[]) => mockCreateWorkspace(...args),
  listEvents: (...args: unknown[]) => mockListEvents(...args),
  createEvent: (...args: unknown[]) => mockCreateEvent(...args),
  listWorkspaceFrames: () => mockListFrames(),
  listPickableFrameVersions: async () => [],
  publishFrameVersion: (...args: unknown[]) => mockPublish(...args),
}));
const mockListFrames = jest.fn();
const mockPublish = jest.fn();

const PERSONAL = { workspaceId: "WsMe", name: "내 공간", type: "PERSONAL", role: "OWNER" };
const ORG = { workspaceId: "WsOrg", name: "하루컷 웨딩팀", type: "ORGANIZATION", role: "OWNER" };

beforeEach(() => {
  jest.clearAllMocks();
  mockQuery = "";
  mockListEvents.mockResolvedValue([]);
  mockListFrames.mockResolvedValue([]);
  mockListMyEvents.mockResolvedValue([]);
  mockListMembers.mockResolvedValue([]);
});

it("업체 공간이면 사진을 멤버가 받지 않는다고 안내한다", async () => {
  mockListWorkspaces.mockResolvedValue([{ ...ORG, kind: "ENTERPRISE" }]);
  render(<StudioHome />);
  expect(await screen.findByText(/행사 사진은 멤버가 받지 않고/)).toBeInTheDocument();
});

it("주최자 공간이면 그 안내가 없다", async () => {
  mockListWorkspaces.mockResolvedValue([ORG]);
  render(<StudioHome />);
  await screen.findByRole("heading", { name: "행사 운영" });
  expect(screen.queryByText(/행사 사진은 멤버가 받지 않고/)).not.toBeInTheDocument();
});

// 행사는 조직 공간에만 만든다 — 개인 공간은 탈퇴 때 통째로 지워진다.
it("운영 공간이 없으면 개인 공간이 있어도 공간 만들기부터 보여 준다", async () => {
  mockListWorkspaces.mockResolvedValue([PERSONAL]);
  mockCreateWorkspace.mockResolvedValue(ORG);
  render(<StudioHome />);

  expect(await screen.findByRole("heading", { name: "먼저 회사·팀 이름을 알려 주세요" })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("회사·팀 이름"), { target: { value: "하루컷 웨딩팀" } });
  fireEvent.click(screen.getByRole("button", { name: "시작하기" }));

  await waitFor(() => expect(mockCreateWorkspace).toHaveBeenCalledWith("하루컷 웨딩팀"));
  expect(mockReplace).toHaveBeenCalledWith("/studio?workspace=WsOrg");
  expect(mockListEvents).not.toHaveBeenCalledWith("WsMe");
});

it("공간의 행사를 상태와 함께 보여 준다", async () => {
  mockListWorkspaces.mockResolvedValue([PERSONAL, ORG]);
  mockListEvents.mockResolvedValue([
    {
      eventId: "Ev1",
      status: "LIVE",
      paused: true,
      captureOpen: false,
      joinUrlPath: "/e/wedding-1027",
      settings: { name: "민지 ♥ 준호 결혼식" },
    },
  ]);
  render(<StudioHome />);

  const link = await screen.findByRole("link", { name: /민지 ♥ 준호 결혼식/ });
  expect(link).toHaveAttribute("href", "/studio/events/Ev1");
  expect(screen.getByText("일시 중지")).toBeInTheDocument();
  expect(mockListEvents).toHaveBeenCalledWith("WsOrg");
});

it("참가 주소 규칙에 맞아야 행사를 만들고, 초안은 개인 휴대폰 참가로 시작한다", async () => {
  mockListWorkspaces.mockResolvedValue([ORG]);
  mockCreateEvent.mockResolvedValue({ eventId: "EvNew" });
  render(<StudioHome />);

  fireEvent.change(await screen.findByLabelText("행사 이름"), { target: { value: "졸업식" } });
  fireEvent.change(screen.getByLabelText("참가 주소"), { target: { value: "ab" } });
  expect(screen.getByRole("button", { name: "행사 만들기" })).toBeDisabled();

  fireEvent.change(screen.getByLabelText("참가 주소"), { target: { value: "Grad-2026" } });
  fireEvent.click(screen.getByRole("button", { name: "행사 만들기" }));

  await waitFor(() =>
    expect(mockCreateEvent).toHaveBeenCalledWith("WsOrg", expect.objectContaining({ name: "졸업식", slug: "grad-2026", byodEnabled: true })),
  );
  expect(mockPush).toHaveBeenCalledWith("/studio/events/EvNew");
});

// 받는 곳·목적·보관 기간을 백지에서 쓰지 않게 초안을 넣는다. 공간 기본값이 있으면 그 값을 따른다.
it("새 행사에 동의 초안을 넣되, 공간 기본값에 동의가 있으면 넣지 않는다", async () => {
  mockListWorkspaces.mockResolvedValue([ORG]);
  mockCreateEvent.mockResolvedValue({ eventId: "EvNew" });
  render(<StudioHome />);
  fireEvent.change(await screen.findByLabelText("행사 이름"), { target: { value: "졸업식" } });
  fireEvent.change(screen.getByLabelText("참가 주소"), { target: { value: "grad-2026" } });
  fireEvent.click(screen.getByRole("button", { name: "행사 만들기" }));
  await waitFor(() => expect(mockCreateEvent).toHaveBeenCalled());
  const settings = mockCreateEvent.mock.calls[0][1];
  expect(settings.consentItems).toHaveLength(1);
  expect(settings.consentItems[0].required).toBe(true);
  expect(settings.consentItems[0].body).toContain("하루컷 웨딩팀");
});

it("행사가 있으면 폼을 접어 두고 「새 행사」로 편다. 행에서 복제할 수 있다", async () => {
  mockListWorkspaces.mockResolvedValue([ORG]);
  mockListEvents.mockResolvedValue([
    {
      eventId: "Ev1",
      workspaceId: "WsOrg",
      status: "LIVE",
      paused: false,
      captureOpen: true,
      settingsVersion: 1,
      joinUrlPath: "/e/a",
      currentExperienceVersion: 1,
      settings: { name: "민지 결혼식", captureStartsAt: "2026-11-14T11:00:00+09:00", byodEnabled: true, boothEnabled: true },
    },
  ]);
  render(<StudioHome />);
  const link = await screen.findByRole("link", { name: /민지 결혼식/ });
  expect(link).toHaveTextContent("11월 14일");
  expect(link).toHaveTextContent("휴대폰·부스");
  expect(screen.queryByRole("button", { name: "행사 만들기" })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "새 행사" }));
  expect(screen.getByRole("button", { name: "행사 만들기" })).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "민지 결혼식 복제" }));
  expect(screen.getByDisplayValue("민지 결혼식 복사본")).toBeInTheDocument();
});

// 버튼을 숨긴다고 권한이 생기지 않지만, 쓸 수 없는 버튼을 보여 주지도 않는다.
it("관리자가 아니면 행사 만들기를 보여 주지 않는다", async () => {
  mockListWorkspaces.mockResolvedValue([{ ...ORG, role: "DESIGNER" }]);
  render(<StudioHome />);
  expect(await screen.findByText(/게시는 운영 담당이 해요/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "행사 만들기" })).not.toBeInTheDocument();
});

// 행사 고객은 공간 멤버가 아니다 — 받은 행사만 보이고, 운영 공간이 없어도 목록은 보인다.
it("고객으로 받은 행사를 권한과 함께 보여 준다", async () => {
  mockListWorkspaces.mockResolvedValue([PERSONAL]);
  mockListMyEvents.mockResolvedValue([
    { eventId: "Ev9", name: "민지 ♥ 준호", status: "LIVE", access: { permissions: ["VIEW_PHOTOS", "DOWNLOAD_PHOTOS"] } },
    { eventId: "Ev1", name: "운영하는 행사", status: "LIVE", access: { role: "OWNER", permissions: [] } },
  ]);
  render(<StudioHome />);
  expect(await screen.findByText("민지 ♥ 준호")).toBeInTheDocument();
  expect(screen.getByText("사진 보기 · 사진 내려받기")).toBeInTheDocument();
  // 멤버로 운영하는 행사는 공간의 행사 목록에 나온다.
  expect(screen.queryByText("운영하는 행사")).not.toBeInTheDocument();
  // 공간이 없는 고객에게 공간 만들기를 권하지 않는다. 이 사람에게 이 화면은 사진함 입구다.
  expect(screen.getByRole("heading", { name: "내 행사 사진" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "시작하기" })).not.toBeInTheDocument();
});

it("공간 목록을 받지 못하면 다시 시도할 수 있다", async () => {
  mockListWorkspaces.mockRejectedValueOnce(new Error("down"));
  render(<StudioHome />);
  mockListWorkspaces.mockResolvedValue([ORG]);
  fireEvent.click(await screen.findByRole("button", { name: "다시 시도" }));
  expect(await screen.findByText("하루컷 웨딩팀")).toBeInTheDocument();
});

const ORG_B = { workspaceId: "WsB", name: "두 번째 팀", type: "ORGANIZATION", role: "OWNER" };

// 앞 공간에서 만든 초대 링크가 다음 공간의 것처럼 보이면 엉뚱한 공간 권한을 건네게 된다.
it("공간을 바꾸면 앞 공간에서 만든 초대 링크를 지운다", async () => {
  mockListWorkspaces.mockResolvedValue([ORG, ORG_B]);
  mockInvite.mockResolvedValue({ invitationId: "Iv1", inviteToken: "T".repeat(43), expiresAt: "2026-11-02T00:00:00Z" });
  const { rerender } = render(<StudioHome />);
  fireEvent.click(await screen.findByRole("button", { name: "초대 링크 만들기" }));
  expect(await screen.findByText(/T{43}/)).toBeInTheDocument();

  mockQuery = "workspace=WsB";
  rerender(<StudioHome />);
  await waitFor(() => expect(screen.queryByText(/T{43}/)).not.toBeInTheDocument());
});

it("공간에서 나가면 공간 목록을 다시 받아 그 공간을 지운다", async () => {
  mockListWorkspaces.mockResolvedValueOnce([ORG, ORG_B]).mockResolvedValueOnce([ORG_B]);
  mockListMembers.mockResolvedValue([{ userId: "u-me", name: "나", role: "ADMIN", joinedAt: "2026-10-01T00:00:00Z" }]);
  mockRemoveMember.mockResolvedValue(undefined);
  render(<StudioHome />);
  fireEvent.click(await screen.findByRole("button", { name: "나가기" }));
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "나가기" }));
  await waitFor(() => expect(mockListWorkspaces).toHaveBeenCalledTimes(2));
  expect(mockReplace).toHaveBeenCalledWith("/studio");
  expect(await screen.findByText("두 번째 팀")).toBeInTheDocument();
});

// 운영 담당은 멤버 목록을 보지 못한다(서버 403) — 맡은 행사만 보이고 행사도 만들지 않는다.
it("운영 담당에게는 멤버·프로젝트·행사 만들기를 보이지 않는다", async () => {
  mockListWorkspaces.mockResolvedValue([{ ...ORG, role: "OPERATOR" }]);
  render(<StudioHome />);

  expect(await screen.findByText("운영 담당은 맡은 행사만 보여요.", { exact: false })).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "멤버" })).not.toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "프로젝트와 기본값" })).not.toBeInTheDocument();
  expect(mockListMembers).not.toHaveBeenCalled();
});

// 멤버 목록이 없어도 운영 담당은 스스로 나갈 수 있어야 한다(Codex #554) — 본인 탈퇴는 어느 역할이든 된다.
it("운영 담당은 멤버 목록 없이도 이 공간에서 나갈 수 있다", async () => {
  mockListWorkspaces.mockResolvedValueOnce([{ ...ORG, role: "OPERATOR" }]).mockResolvedValue([]);
  mockRemoveMember.mockResolvedValue(undefined);
  render(<StudioHome />);

  fireEvent.click(await screen.findByRole("button", { name: "이 공간에서 나가기" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "나가기" }));

  await waitFor(() => expect(mockRemoveMember).toHaveBeenCalledWith("WsOrg", "me"));
  expect(mockReplace).toHaveBeenCalledWith("/studio");
  await waitFor(() => expect(mockListWorkspaces).toHaveBeenCalledTimes(2));
});

// 재대조 항목: 초대 기본 역할이 디자이너인데 행사 목록은 403 이고 프레임 입구는 행사 화면 안에만 있었다.
it("디자이너에게는 행사 목록을 부르지 않고 공간 프레임 작업 자리를 보인다", async () => {
  mockListWorkspaces.mockResolvedValue([{ ...ORG, role: "DESIGNER" }]);
  mockListFrames.mockResolvedValue([{ frameId: 7, title: "웨딩 아이보리", frameType: "CLASSIC" }]);
  render(<StudioHome />);

  expect(await screen.findByRole("heading", { name: "공간 프레임" })).toBeInTheDocument();
  expect(await screen.findByText("웨딩 아이보리")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "발행하기" })).toBeInTheDocument();
  expect(mockListEvents).not.toHaveBeenCalled();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("보기 전용은 프레임을 볼 수만 있다", async () => {
  mockListWorkspaces.mockResolvedValue([{ ...ORG, role: "VIEWER" }]);
  mockListFrames.mockResolvedValue([{ frameId: 7, title: "웨딩 아이보리", frameType: "CLASSIC" }]);
  render(<StudioHome />);

  expect(await screen.findByText("웨딩 아이보리")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "고치기" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "발행하기" })).not.toBeInTheDocument();
  expect(mockListEvents).not.toHaveBeenCalled();
});

// 행사 목록 API 는 디자이너에게 닫혀 있다. 꾸밀 행사는 me/events 에서 고른다.
it("디자이너에게 지금 공간에서 꾸밀 행사만 보여 주고 행사 화면으로 잇는다", async () => {
  mockListWorkspaces.mockResolvedValue([{ ...ORG, role: "DESIGNER" }]);
  const designer = { role: "DESIGNER", permissions: [], operations: ["EDIT_THEME"] };
  mockListMyEvents.mockResolvedValue([
    { eventId: "Ev1", name: "봄 결혼식", status: "LIVE", workspaceId: "WsOrg", access: designer },
    { eventId: "Ev2", name: "끝난 행사", status: "CAPTURE_CLOSED", workspaceId: "WsOrg", access: designer },
    { eventId: "Ev3", name: "다른 공간 행사", status: "DRAFT", workspaceId: "WsB", access: designer },
    { eventId: "Ev4", name: "직접 운영하는 행사", status: "LIVE", workspaceId: "WsOrg", access: { role: "OWNER", permissions: [], operations: ["MANAGE_EVENT", "EDIT_THEME"] } },
  ]);
  render(<StudioHome />);

  expect(await screen.findByRole("heading", { name: "꾸밀 행사" })).toBeInTheDocument();
  const link = screen.getByRole("link", { name: /봄 결혼식/ });
  expect(link).toHaveAttribute("href", "/studio/events/Ev1");
  expect(within(link).getByText("게시됨")).toBeInTheDocument();
  expect(screen.queryByText("끝난 행사")).not.toBeInTheDocument();
  expect(screen.queryByText("다른 공간 행사")).not.toBeInTheDocument();
  expect(screen.queryByText("직접 운영하는 행사")).not.toBeInTheDocument();
  expect(mockListEvents).not.toHaveBeenCalled();
});

it("꾸밀 행사가 없는 디자이너에게는 그 칸을 비워 두지 않는다", async () => {
  mockListWorkspaces.mockResolvedValue([{ ...ORG, role: "DESIGNER" }]);
  render(<StudioHome />);
  expect(await screen.findByRole("heading", { name: "공간 프레임" })).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "꾸밀 행사" })).not.toBeInTheDocument();
});

it("운영 담당에게는 꾸밀 행사 칸이 없다", async () => {
  mockListWorkspaces.mockResolvedValue([{ ...ORG, role: "OPERATOR" }]);
  mockListMyEvents.mockResolvedValue([
    { eventId: "Ev1", name: "맡은 행사", status: "LIVE", workspaceId: "WsOrg", access: { role: "OPERATOR", permissions: [], operations: ["MANAGE_EVENT"] } },
  ]);
  render(<StudioHome />);
  await screen.findByText("운영 담당은 맡은 행사만 보여요.", { exact: false });
  expect(screen.queryByRole("heading", { name: "꾸밀 행사" })).not.toBeInTheDocument();
});

// 행사 운영은 개인 화면과 섞지 않는다(2026-11-14). 폰의 첫 화면에서 개인 홈으로 가는 「<」를 두지 않고,
// 계정은 데스크톱과 같은 사람 아이콘(MY)으로 간다.
it("행사 운영 첫 화면에는 개인 홈으로 가는 길이 없고, 계정으로 가는 사람 아이콘만 있다", async () => {
  mockListWorkspaces.mockResolvedValue([ORG]);
  render(<StudioHome />);
  await screen.findByRole("heading", { name: "행사 운영" });

  expect(screen.getByRole("link", { name: "마이페이지" })).toHaveAttribute("href", "/mypage");
  expect(document.querySelector('a[href="/home"]')).toBeNull();
});

// Codex 리뷰 #606 — 공간을 바꾼 뒤 새 목록이 늦으면 이전 공간의 행사가 지금 공간의 것처럼 보였다(누르면 이전 공간의 행사).
it("공간을 바꾸면 새 목록이 올 때까지 이전 공간의 행사를 보이지 않는다", async () => {
  mockListWorkspaces.mockResolvedValue([PERSONAL, ORG, ORG_B]);
  mockListEvents.mockImplementation((workspaceId: string) =>
    workspaceId === "WsOrg"
      ? Promise.resolve([{ eventId: "EvA", status: "LIVE", paused: false, captureOpen: true, joinUrlPath: "/e/a", settings: { name: "A 공간 행사" } }])
      : new Promise(() => {}),
  );
  mockQuery = "workspace=WsOrg";
  const { rerender } = render(<StudioHome />);
  await screen.findByRole("link", { name: /A 공간 행사/ });

  mockQuery = "workspace=WsB";
  rerender(<StudioHome />);
  await waitFor(() => expect(mockListEvents).toHaveBeenCalledWith("WsB"));
  expect(screen.queryByRole("link", { name: /A 공간 행사/ })).toBeNull();
});

function eventRow(i: number, status: string, captureStartsAt: string) {
  return {
    eventId: `Ev${i}`,
    workspaceId: "WsOrg",
    status,
    paused: false,
    captureOpen: false,
    joinUrlPath: `/e/${i}`,
    settings: { name: `행사 ${i}번`, captureStartsAt },
  };
}

it("운영 중인 행사는 빠른 날짜부터, 끝난 행사는 최근 것부터 보여 준다", async () => {
  mockListWorkspaces.mockResolvedValue([ORG]);
  mockListEvents.mockResolvedValue([
    eventRow(1, "ARCHIVED", "2026-03-07T11:00:00+09:00"),
    eventRow(2, "CAPTURE_CLOSED", "2026-12-05T11:00:00+09:00"),
    eventRow(3, "LIVE", "2027-02-06T11:00:00+09:00"),
    eventRow(4, "LIVE", "2027-01-09T11:00:00+09:00"),
  ]);
  render(<StudioHome />);
  const links = await screen.findAllByRole("link", { name: /행사 \d번/ });
  expect(links.map((link) => link.getAttribute("href"))).toEqual([4, 3, 2, 1].map((i) => `/studio/events/Ev${i}`));
  // 한눈에 보이는 목록에는 찾기를 두지 않는다.
  expect(screen.queryByRole("searchbox", { name: "행사 이름으로 찾기" })).not.toBeInTheDocument();
});

it("행사가 많으면 이름으로 찾는다", async () => {
  mockListWorkspaces.mockResolvedValue([ORG]);
  mockListEvents.mockResolvedValue(Array.from({ length: 11 }, (_, i) => eventRow(i + 1, "LIVE", "2027-01-09T11:00:00+09:00")));
  render(<StudioHome />);
  const search = await screen.findByRole("searchbox", { name: "행사 이름으로 찾기" });

  fireEvent.change(search, { target: { value: "행사 7" } });
  expect(screen.getAllByRole("link", { name: /행사 \d+번/ })).toHaveLength(1);
  fireEvent.change(search, { target: { value: "없는 이름" } });
  expect(screen.getByText("이 이름의 행사가 없어요.")).toBeInTheDocument();
});
