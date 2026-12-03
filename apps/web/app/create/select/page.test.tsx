/**
 * 사진 고르기 화면. 꾸미기(테두리·보정·이름)는 2026-12-03 별도 화면으로 옮겼다 — 그 규칙의 시험은
 * app/create/decorate/page.test.tsx 에 있다. 여기 남은 것은 다시 찍기·불러오기·꾸미기로 넘어가는 길이다.
 */
import type { MouseEvent, ReactNode } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import ShootSelectPage from "@/app/create/select/page";
import { useGuestTrialStore } from "@/lib/guestTrialStore";
import type { RemoteFrameThemeState } from "@/hooks/useRemoteFrameTheme";

const mockReload = jest.fn();
const noop = jest.fn();


const mockThemeState: RemoteFrameThemeState = {
  data: null,
  error: null,
  isLoading: false,
  reload: mockReload,
};

const mockShootSession = {
  frameId: "grid-4" as string | null,
  remoteFrameId: null as number | null,
  shots: ["/shot-1.png"],
  selectedIndexes: [0, null, null, null] as Array<number | null>,
  borderColor: "#18181a",
  outputFilter: "NONE" as string,
  toggleSelect: noop,
  setBorderColor: jest.fn(),
  setOutputFilter: jest.fn(),
  source: "capture" as "capture" | "upload",
  resetShots: jest.fn(),
  addShotPhotos: jest.fn(),
};

const mockReplace = jest.fn();
const mockPush = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace, push: mockPush, prefetch: jest.fn() }),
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

// 사진 고르기 판은 대역이다. 꾸미기 쪽을 넘기면 그대로 그려 「없다」를 확인한다.
jest.mock("@/components/frame/FrameSelectPanel", () => ({
  FrameSelectPanel: ({
    renderExtraControls,
    onAddPhotos,
    onNext,
    photosNotice,
  }: {
    renderExtraControls?: () => ReactNode;
    onAddPhotos?: () => void;
    onNext: () => void;
    photosNotice?: string | null;
  }) => (
    <div data-testid="frame-select-panel">
      {photosNotice ? <p data-testid="photos-notice">{photosNotice}</p> : null}
      {onAddPhotos ? <button type="button" onClick={onAddPhotos}>사진 불러오기</button> : null}
      <button type="button" onClick={onNext}>다음</button>
      {renderExtraControls?.()}
    </div>
  ),
}));

jest.mock("@/hooks/useRemoteFrameTheme", () => ({
  useRemoteFrameThemeState: () => mockThemeState,
}));

jest.mock("@/lib/shootSessionStore", () => ({
  useShootSession: () => mockShootSession,
}));

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(mockThemeState, { data: null, error: null, isLoading: false });
  Object.assign(mockShootSession, { frameId: "grid-4", remoteFrameId: null, source: "capture", outputFilter: "NONE", shots: ["/shot-1.png"] });
  useGuestTrialStore.setState({ accessMode: "member", hydrated: true });
});

/*
  「다시 찍기」는 처음부터 새로 찍는다(2026-11-14). 찍은 사진을 들고 가면 촬영 화면이 다 찍은 것으로
  보고 이 화면으로 되돌린다 — 다시 찍을 길이 막힌다.
*/
test("다시 찍기는 찍은 사진을 비우고 촬영으로 간다", () => {
  render(<ShootSelectPage />);
  fireEvent.click(screen.getByRole("link", { name: "다시 찍기" }));
  expect(mockShootSession.resetShots).toHaveBeenCalledTimes(1);
});

// 새 탭으로 여는 클릭은 이 탭을 떠나지 않는다. 찍은 사진은 이 탭에만 있어 지우면 되찾을 길이 없다.
test.each([{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { button: 1 }])(
  "새 탭으로 여는 다시 찍기(%o)는 사진을 비우지 않는다",
  (init) => {
    render(<ShootSelectPage />);
    fireEvent.click(screen.getByRole("link", { name: "다시 찍기" }), init);
    expect(mockShootSession.resetShots).not.toHaveBeenCalled();
  },
);

test("다 고르면 꾸미기 화면으로 간다 — 꾸미기는 이 화면에 없다", () => {
  render(<ShootSelectPage />);
  expect(screen.queryByRole("group", { name: "보정" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "다음" }));
  expect(mockPush).toHaveBeenCalledWith("/create/decorate?from=select");
});

/*
  갤러리에서 불러오기(2026-11-15 「프레임 고르고 나면 바로 사진 고르기로 들어가서 거기서 올릴 수 있게」). 따로
  화면이 없고, 이 화면의 사진 목록 맨 앞 칸으로 불러온다. 회원에게만 그 칸이 있다.
*/
describe("갤러리에서 불러오기", () => {
  beforeEach(() => {
    Object.assign(mockShootSession, { source: "upload", shots: [] });
  });

  // 안내 한 줄(「고른 사진은 빈 칸부터 차례로 들어가요」)은 뺐다 — 불러온 사진은 목록에 올라가고 눌러서 넣는다(2026-11-15).
  test("사진이 없어도 돌려보내지 않고, 회원에게 불러오기 칸만 준다", () => {
    render(<ShootSelectPage />);

    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "사진 불러오기" })).toBeInTheDocument();
    expect(screen.queryByTestId("photos-notice")).toBeNull();
    expect(document.querySelector('input[type="file"]')).not.toBeNull();
  });

  test("뒤로가기는 불러온 사진을 들고 프레임을 다시 고른다", () => {
    render(<ShootSelectPage />);

    const back = screen.getByRole("link", { name: "프레임 다시 고르기" });
    expect(back).toHaveAttribute("href", "/create?source=upload&keepShots=1");
    fireEvent.click(back);
    expect(mockShootSession.resetShots).not.toHaveBeenCalled();
  });

  // 그 사이 비회원이 되면(세션이 끊겼다고 확인됨) 불러온 사진을 버리고 회원 전용 안내로 돌려보낸다.
  test("비회원이면 불러온 사진을 버리고 회원 전용 안내로 돌려보낸다", () => {
    mockShootSession.shots = ["/upload-1.png"];
    useGuestTrialStore.setState({ accessMode: "guest", hydrated: true });
    render(<ShootSelectPage />);

    expect(screen.queryByRole("button", { name: "사진 불러오기" })).toBeNull();
    expect(mockShootSession.resetShots).toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith("/create?guestNotice=restricted&frame=grid-4");
  });

  test("찍은 사진(촬영)이 없으면 그대로 찍으러 돌아간다", () => {
    Object.assign(mockShootSession, { source: "capture", shots: [] });
    render(<ShootSelectPage />);

    expect(mockReplace).toHaveBeenCalledWith("/create/capture");
    expect(screen.queryByRole("button", { name: "사진 불러오기" })).toBeNull();
  });
});
