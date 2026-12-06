import { render, screen } from "@testing-library/react";
import { CaptureScreen, type CaptureScreenFlow } from "@/components/capture/CaptureScreen";
import { MANUAL_TIMER } from "@/components/capture/useShootingCamera";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

function flow(overrides: Partial<CaptureScreenFlow>): CaptureScreenFlow {
  return {
    videoRef: { current: null },
    canvasRef: { current: null },
    shutterAudioRef: { current: null },
    isCameraReady: true,
    isCheckingCameraPermission: false,
    isSwitchingCamera: false,
    isShooting: false,
    countdown: null,
    shotCount: 0,
    timerSeconds: 3,
    setTimerSeconds: () => {},
    startCamera: async () => {},
    startShooting: () => {},
    handleShootNow: () => {},
    switchCamera: async () => {},
    canFlipCamera: true,
    cameraFacingMode: "user",
    MAX_SHOTS: 8,
    TIMER_OPTIONS: [MANUAL_TIMER, 3, 5, 10],
    ...overrides,
  } as CaptureScreenFlow;
}

const SLOT = { width: 1700, height: 1200 };

// 2026-12-05 「카메라 허용이 켜져 있을 때 카메라 전환을 하면 안내 문구가 떠」 — 바꾸는 틈에 허용 안내·「카메라 켜기」가 비쳤다.
it("카메라를 바꾸는 동안에는 허용 안내도 「카메라 켜기」도 보이지 않고 셔터 자리가 그대로다", () => {
  render(<CaptureScreen flow={flow({ isCameraReady: false, isSwitchingCamera: true })} slot={SLOT} />);

  expect(screen.queryByText(/허용해 주세요/)).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "카메라 켜기" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "찍기 시작" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "카메라 전환" })).toBeDisabled();
});

it("카메라가 꺼져 있으면(바꾸는 중이 아니면) 켜는 안내와 「카메라 켜기」를 둔다", () => {
  render(<CaptureScreen flow={flow({ isCameraReady: false })} slot={SLOT} />);

  expect(screen.getByText(/허용해 주세요/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "카메라 켜기" })).toBeInTheDocument();
});

it("보정을 끄는 단추는 없다 — 촬영할 때는 늘 켠다", () => {
  render(<CaptureScreen flow={flow({})} slot={SLOT} />);

  expect(screen.queryByRole("button", { name: "기본 보정" })).not.toBeInTheDocument();
});
