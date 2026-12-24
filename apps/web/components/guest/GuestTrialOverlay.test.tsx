import { act, fireEvent, render, screen } from "@testing-library/react";
import { GuestTrialOverlay } from "@/components/guest/GuestTrialOverlay";
import { useGuestTrialStore, type GuestNoticeState } from "@/lib/guestTrialStore";

const mockPush = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: mockPush }) }));

function show(notice: GuestNoticeState) {
  render(<GuestTrialOverlay />);
  act(() => useGuestTrialStore.getState().setNotice(notice));
}

beforeEach(() => {
  mockPush.mockClear();
  act(() => useGuestTrialStore.setState({ notice: null }));
});

it("알릴 것이 없으면 아무것도 그리지 않는다", () => {
  const { container } = render(<GuestTrialOverlay />);
  expect(container).toBeEmptyDOMElement();
});

// 비회원이 회원 전용 화면에 들어오려다 돌려보내졌을 때 뜨는 창(프록시가 guestNotice=restricted 를 붙인다).
describe("체험 범위 안내", () => {
  beforeEach(() => {
    render(<GuestTrialOverlay />);
    act(() => useGuestTrialStore.getState().showGuestRestrictedNotice());
  });

  it("제목과 두 갈래 단추를 보인다", () => {
    expect(screen.getByRole("dialog", { name: "지금은 체험 기능만 이용할 수 있어요" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "로그인하기" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "촬영 계속하기" })).toBeInTheDocument();
  });

  it.each([
    ["로그인하기", "/login"],
    ["촬영 계속하기", "/create"],
  ])("「%s」는 창을 닫고 %s 로 보낸다", (label, href) => {
    fireEvent.click(screen.getByRole("button", { name: label }));

    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith(href);
    expect(useGuestTrialStore.getState().notice).toBeNull();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("X 는 어디로도 보내지 않고 닫기만 한다", () => {
    fireEvent.click(screen.getByRole("button", { name: "알림 닫기" }));

    expect(mockPush).not.toHaveBeenCalled();
    expect(useGuestTrialStore.getState().notice).toBeNull();
  });
});

describe("단추가 하는 일의 우선순위", () => {
  it("콜백이 붙은 단추는 콜백만 한다 — 주소가 같이 있어도 이동하지 않는다", () => {
    const onSelect = jest.fn();
    show({ title: "저장할까요?", message: "보관물이 있어요.", actions: [{ id: "save-guest-handoff", label: "이 계정에 저장하기", href: "/history", onSelect }] });

    fireEvent.click(screen.getByRole("button", { name: "이 계정에 저장하기" }));

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(mockPush).not.toHaveBeenCalled();
    expect(useGuestTrialStore.getState().notice).toBeNull();
  });

  it("콜백이 다음 창을 띄우면 그 창이 남는다 — 닫기가 콜백보다 먼저다", () => {
    const next: GuestNoticeState = { title: "정말 버릴까요?", message: "되돌릴 수 없어요.", actions: [{ id: "dismiss", label: "닫기" }] };
    show({
      title: "저장할까요?",
      message: "보관물이 있어요.",
      actions: [{ id: "discard-guest-handoff", label: "보관물 버리기", onSelect: () => useGuestTrialStore.getState().setNotice(next) }],
    });

    fireEvent.click(screen.getByRole("button", { name: "보관물 버리기" }));

    expect(screen.getByRole("dialog", { name: "정말 버릴까요?" })).toBeInTheDocument();
  });

  it("주소가 붙은 단추는 이름에 딸린 기본 주소 대신 그 주소로 간다", () => {
    show({ title: "다시 로그인해 주세요", message: "세션이 끝났어요.", actions: [{ id: "go-login", label: "다시 로그인하기", href: "/login?reauth=1&redirectTo=%2Fhistory" }] });

    fireEvent.click(screen.getByRole("button", { name: "다시 로그인하기" }));

    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith("/login?reauth=1&redirectTo=%2Fhistory");
    expect(useGuestTrialStore.getState().notice).toBeNull();
  });

  it.each(["dismiss", "save-guest-handoff"] as const)("콜백도 주소도 없는 %s 는 닫기만 한다", (id) => {
    show({ title: "알림", message: "확인해 주세요.", actions: [{ id, label: "닫기", variant: "secondary" }] });

    fireEvent.click(screen.getByRole("button", { name: "닫기" }));

    expect(mockPush).not.toHaveBeenCalled();
    expect(useGuestTrialStore.getState().notice).toBeNull();
  });
});
