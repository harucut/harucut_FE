/**
 * 알림 켜기 칸은 앱 셸 안에서만 그린다 — 브라우저에는 셸이 없어 눌러도 아무 일도 일어나지 않는다.
 */
import { render, screen } from "@testing-library/react";
import { NativeNotificationSetting } from "@/components/mobile/NativeNotificationSetting";
import { enterShell, leaveShell } from "@/tests/nativeShell";

afterEach(() => {
  leaveShell();
});

it("브라우저에서는 아무것도 그리지 않는다", () => {
  const { container } = render(<NativeNotificationSetting />);

  expect(container).toBeEmptyDOMElement();
});

it("앱 셸 안에서는 「알림 켜기」를 둔다", () => {
  enterShell();
  render(<NativeNotificationSetting />);

  expect(screen.getByRole("button", { name: "알림 켜기" })).toBeEnabled();
});
