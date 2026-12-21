import { render, screen } from "@testing-library/react";
import StickerEditorPage from "@/app/theme/sticker/page";
import { useThemeSession } from "@/lib/themeSessionStore";

const mockReplace = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ replace: mockReplace }) }));

jest.mock("@/components/theme/editor/ThemeEditorPage", () => ({
  ThemeEditorPage: ({ frameId }: { frameId: string }) => <div data-testid="theme-editor-page">{frameId}</div>,
}));

const initial = useThemeSession.getState();

beforeEach(() => {
  jest.clearAllMocks();
  useThemeSession.setState(initial, true);
});

// 편집기는 「어느 프레임을 꾸미는가」가 있어야 열린다. 주소로 바로 열면 프레임 목록으로 돌려보낸다.
test("프레임을 고르지 않고 열면 편집기를 그리지 않고 프레임 목록으로 돌려보낸다", () => {
  useThemeSession.setState({ frameId: null });
  render(<StickerEditorPage />);

  expect(mockReplace).toHaveBeenCalledWith("/theme");
  expect(screen.queryByTestId("theme-editor-page")).toBeNull();
});

test("고른 프레임이 있으면 그 프레임으로 편집기를 연다", () => {
  useThemeSession.setState({ frameId: "classic-4" });
  render(<StickerEditorPage />);

  expect(mockReplace).not.toHaveBeenCalled();
  expect(screen.getByTestId("theme-editor-page")).toHaveTextContent("classic-4");
});
