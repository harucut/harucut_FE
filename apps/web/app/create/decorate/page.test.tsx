/**
 * 꾸미기 화면(2026-12-03 사진 고르기에서 떼어 낸 한 단계). 아래 규칙은 고르기 화면에 있던 그대로 옮겼다.
 *
 * 테두리 색은 기본 프레임에서만 고른다 — 저장한(꾸민) 프레임을 골랐으면 꾸미기에 색 고르기가 없다(2026-11-15
 * 「저장된 프레임 골랐을 때만 색 고르는 걸 없애라는 거였지」. 같은 날 한때 모든 프레임에서 걷었다가 되살렸다).
 *
 * 이 화면에서 났던 회귀 하나를 못박는다 — 꾸민 프레임의 내용을 못 읽으면 잠겨야 할
 * 배경색 고르기가 열렸다. 서버 합성은 remoteFrameId 만 보고 프레임에 저장된 배경을 쓰므로
 * (lib/fourcutCompose.ts 의 usesStoredBackground) 그때 고른 색은 저장되면서 버려진다.
 * 사용자에게는 "골랐는데 안 먹었다"로만 보이는 실패다.
 *
 * 그래서 잠금은 내용이 아니라 remoteFrameId 로 가른다. 조회 중에도 열지 않는다 —
 * 판정이 뒤집히는 순간 이미 고른 값이 사라진다.
 */
import type { MouseEvent, ReactNode } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import ShootDecoratePage from "@/app/create/decorate/page";
import { useGuestTrialStore } from "@/lib/guestTrialStore";
import type { RemoteFrameThemeState } from "@/hooks/useRemoteFrameTheme";
import type { ThemeExportJson } from "@/lib/types/themeEditor";

const mockReload = jest.fn();
const noop = jest.fn();

const theme: ThemeExportJson = {
  frameId: "grid-4",
  background: { type: "COLOR", value: "#112233" },
  components: [],
};

const mockThemeState: RemoteFrameThemeState = {
  data: null,
  error: null,
  isLoading: false,
  reload: mockReload,
};

const mockShootSession = {
  frameId: "grid-4" as string | null,
  remoteFrameId: null as number | null,
  shots: ["/shot-1.png", "/shot-2.png", "/shot-3.png", "/shot-4.png"],
  selectedIndexes: [0, 1, 2, 3] as Array<number | null>,
  borderColor: "#18181a",
  outputFilter: "NONE" as string,
  photoName: "",
  setPhotoName: jest.fn(),
  toggleSelect: noop,
  setBorderColor: jest.fn(),
  setOutputFilter: jest.fn(),
  source: "capture" as "capture" | "upload",
  resetShots: jest.fn(),
  addShotPhotos: jest.fn(),
};

const mockReplace = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace, push: jest.fn(), prefetch: jest.fn() }),
}));

jest.mock("@/components/layout/PageHeader", () => ({
  PageHeader: ({
    title,
    backHref,
    backLabel,
    onBackClick,
  }: {
    title: ReactNode;
    backHref?: string;
    backLabel?: string;
    onBackClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
  }) => (
    <div>
      {title}
      {/* 이동은 진짜 Link 가 한다. 여기서는 눌렀을 때 함께 하는 일만 본다. */}
      {backHref ? (
        <a href={backHref} aria-label={backLabel} onClick={(event) => { event.preventDefault(); onBackClick?.(event); }} />
      ) : null}
    </div>
  ),
}));

// 미리보기는 대역이다 — 이 화면에서 볼 것은 꾸미기 조작과 넘어가는 길이다.
jest.mock("@/components/frame/FramePreview", () => ({
  FramePreview: () => <div data-testid="frame-preview" />,
}));

jest.mock("@/hooks/useRemoteFrameTheme", () => ({
  useRemoteFrameThemeState: () => mockThemeState,
}));

jest.mock("@/lib/shootSessionStore", () => ({
  useShootSession: () => mockShootSession,
}));

/** 테두리 색 견본 묶음. 꾸민 프레임이면 통째로 없다. */
const colorPicker = () => screen.queryByRole("group", { name: "테두리 색" });

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(mockThemeState, { data: null, error: null, isLoading: false });
  Object.assign(mockShootSession, { frameId: "grid-4", remoteFrameId: null, source: "capture", outputFilter: "NONE", selectedIndexes: [0, 1, 2, 3] });
  // 기본은 쿠키를 읽은 회원이다. 비회원 시험은 따로 바꾼다.
  useGuestTrialStore.setState({ accessMode: "member", hydrated: true });
});

test("꾸민 프레임의 조회가 실패해도 테두리 색 고르기는 잠긴 채다", () => {
  mockShootSession.remoteFrameId = 7;
  Object.assign(mockThemeState, { error: new Error("boom") });

  render(<ShootDecoratePage />);

  expect(colorPicker()).toBeNull();
  // 못 바꾸는 까닭은 화면 위 배너 하나가 사실대로 말한다(다음 시험). 꾸미기 안에서 다시 말하지 않는다.
  expect(screen.getAllByRole("status")).toHaveLength(1);
});

test("조회에 실패하면 사실대로 말하고 다시 부를 길을 준다", () => {
  mockShootSession.remoteFrameId = 7;
  Object.assign(mockThemeState, { error: new Error("boom") });

  render(<ShootDecoratePage />);

  expect(screen.getByRole("status")).toHaveTextContent(
    "프레임을 불러오지 못해 배경색을 바꿀 수 없어요.",
  );

  fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
  expect(mockReload).toHaveBeenCalledTimes(1);
});

test("조회 중에는 열어 두지 않는다 — 곧 뒤집힐 판정이다", () => {
  mockShootSession.remoteFrameId = 7;
  Object.assign(mockThemeState, { isLoading: true });

  render(<ShootDecoratePage />);

  expect(colorPicker()).toBeNull();
  // 아직 실패가 아니라 조회 중이다. 실패 배너를 미리 띄우지 않는다.
  expect(screen.queryByRole("status")).toBeNull();
  // 보정은 꾸민 프레임에서도 고른다.
  expect(screen.getByRole("group", { name: "보정" })).toBeInTheDocument();
});

test("꾸민 프레임을 읽어 왔으면 테두리는 프레임이 정한다 — 고르기를 두지 않는다", () => {
  mockShootSession.remoteFrameId = 7;
  Object.assign(mockThemeState, { data: theme });

  render(<ShootDecoratePage />);

  expect(colorPicker()).toBeNull();
  expect(screen.queryByRole("status")).toBeNull();
  expect(screen.getByRole("group", { name: "보정" })).toBeInTheDocument();
});

test("꾸민 프레임을 안 쓰면 테두리 색을 고를 수 있다", () => {
  render(<ShootDecoratePage />);

  expect(colorPicker()).not.toBeNull();
  expect(screen.queryByRole("status")).toBeNull();
});

test("견본을 누르면 세션에 '#rrggbb' 로 넣는다", () => {
  render(<ShootDecoratePage />);

  fireEvent.click(screen.getByRole("button", { name: "블러시 핑크" }));
  expect(mockShootSession.setBorderColor).toHaveBeenCalledWith("#f4c6d0");
});

// 「비회원이면 보정은 선택 못하도록 해」(2026-11-15). 견본은 잠긴 채 보이고, 남아 있던 보정은 기본으로 되돌린다.
test("비회원은 보정을 고를 수 없고, 고른 보정이 남아 있으면 기본으로 되돌린다", () => {
  useGuestTrialStore.setState({ accessMode: "guest", hydrated: true });
  mockShootSession.outputFilter = "B&W";
  render(<ShootDecoratePage />);

  expect(screen.getByText("회원 전용")).toBeInTheDocument();
  expect(mockShootSession.setOutputFilter).toHaveBeenCalledWith("NONE");
  // 테두리 색은 비회원도 고른다.
  expect(colorPicker()).not.toBeNull();
});

test("회원은 보정을 그대로 고른다", () => {
  mockShootSession.outputFilter = "B&W";
  render(<ShootDecoratePage />);

  expect(screen.queryByText("회원 전용")).toBeNull();
  expect(mockShootSession.setOutputFilter).not.toHaveBeenCalled();
});


test("하루컷 생성하기를 누르면 완성 화면으로 바꿔 낀다", () => {
  render(<ShootDecoratePage />);
  fireEvent.click(screen.getByRole("button", { name: "하루컷 생성하기" }));
  expect(mockReplace).toHaveBeenCalledWith("/create/result");
});

test("4장을 다 고르지 않고 들어오면 고르기로 돌려보낸다", () => {
  mockShootSession.selectedIndexes = [0, 1, null, null];
  render(<ShootDecoratePage />);
  expect(mockReplace).toHaveBeenCalledWith("/create/select");
  expect(screen.queryByRole("button", { name: "하루컷 생성하기" })).toBeNull();
});
