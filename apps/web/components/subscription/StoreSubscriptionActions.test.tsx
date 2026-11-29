import { fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { StoreBuyButton, StoreRestoreButton, resetStorePlusPriceForTest, useStorePlusPrice } from "@/components/subscription/StoreSubscriptionActions";

const shell = { native: false, supports: false, platform: "ios" };
const mockBuy = jest.fn();
const mockRestore = jest.fn();
const mockProducts = jest.fn();

// 앱 결제를 연 상태로 본다(기본값은 사업 결정 전이라 꺼져 있다).
// 출시 스위치(STORE_PURCHASES_ENABLED)가 꺼져 있어도 구매 흐름 자체는 지킨다 — 켠 상태로 시험한다.
jest.mock("@harucut/shared", () => ({
  ...jest.requireActual("@harucut/shared"),
  STORE_PURCHASES_ENABLED: true,
  storePurchasesOpenOn: (platform: string) => platform === "ios",
}));
jest.mock("@/lib/nativeBridge", () => ({
  getNativeShell: () => (shell.native ? { version: 3, platform: shell.platform } : null),
  supportsStorePurchase: () => shell.supports,
  nativeStoreProducts: (...a: unknown[]) => mockProducts(...a),
}));
jest.mock("@/lib/storePurchase", () => ({
  buyPlusInApp: (...a: unknown[]) => mockBuy(...a),
  restoreInApp: (...a: unknown[]) => mockRestore(...a),
}));

beforeEach(() => {
  jest.clearAllMocks();
  resetStorePlusPriceForTest();
  shell.native = false;
  shell.supports = false;
  shell.platform = "ios";
  mockProducts.mockResolvedValue({ ok: true, value: [{ productId: "harucut.plus.monthly", displayPrice: "₩3,900", title: "플러스" }] });
});

// 스토어 결제는 웹 결제로 우회하지 않는다(R5 12절) — 브라우저에서는 대체 내용만, 구버전 셸에는 업데이트 안내만.
it("브라우저에서는 대체 내용을, 구버전 셸에서는 업데이트 안내를 보인다", async () => {
  const { unmount } = render(<StoreBuyButton fallback={<p>결제 준비 중</p>} />);
  expect(await screen.findByText("결제 준비 중")).toBeInTheDocument();
  unmount();

  shell.native = true;
  render(<StoreBuyButton fallback={<p>결제 준비 중</p>} />);
  expect(await screen.findByText(/앱을 업데이트하면/)).toBeInTheDocument();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

// 서버에 Google Play 검증이 없는 동안 Android 는 돈만 나가고 권한을 못 준다. 버튼을 그리지 않는다.
it("안드로이드 앱에서는 구매·복원 버튼 없이 대체 내용만 보인다", async () => {
  shell.native = true;
  shell.supports = true;
  shell.platform = "android";
  render(
    <>
      <StoreBuyButton fallback={<p>결제 준비 중</p>} />
      <StoreRestoreButton />
    </>,
  );
  expect(await screen.findByText("결제 준비 중")).toBeInTheDocument();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  expect(mockProducts).not.toHaveBeenCalled();
});

it("앱에서는 스토어 가격으로 구독 버튼을 보이고, 마치면 알린다", async () => {
  shell.native = true;
  shell.supports = true;
  const sub = { planTier: "PLUS", status: "ACTIVE" };
  mockBuy.mockResolvedValue({ kind: "done", subscription: sub });
  const onDone = jest.fn();
  render(<StoreBuyButton onDone={onDone} />);

  fireEvent.click(await screen.findByRole("button", { name: "앱에서 구독하기 · ₩3,900" }));
  expect(await screen.findByRole("status")).toHaveTextContent("플러스를 시작했어요.");
  expect(onDone).toHaveBeenCalledWith(sub);
});

it("결제 창을 닫으면 아무 안내도 없고, 복원이 실패하면 문구를 보인다", async () => {
  shell.native = true;
  shell.supports = true;
  mockBuy.mockResolvedValue({ kind: "cancelled" });
  const { unmount } = render(<StoreBuyButton />);
  fireEvent.click(await screen.findByRole("button", { name: /앱에서 구독하기/ }));
  await waitFor(() => expect(mockBuy).toHaveBeenCalled());
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  unmount();

  mockRestore.mockResolvedValue({ kind: "error", message: "이 스토어 계정에 복원할 구독이 없어요." });
  render(<StoreRestoreButton />);
  fireEvent.click(await screen.findByRole("button", { name: "구매 복원" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("이 스토어 계정에 복원할 구독이 없어요.");
  // 사용자가 누른 복원은 스토어와 먼저 동기화한다(iOS AppStore.sync(), Codex #566).
  expect(mockRestore).toHaveBeenCalledWith({ sync: true });
});

it("사기 전에 알릴 것이 있으면 결제 창 대신 안내를 보이고, 확인하면 다시 부른다", async () => {
  shell.native = true;
  shell.supports = true;
  mockBuy.mockResolvedValueOnce({ kind: "confirm", message: "쿠폰 혜택이 바뀌어요." });
  mockBuy.mockResolvedValueOnce({ kind: "cancelled" });
  render(<StoreBuyButton />);

  fireEvent.click(await screen.findByRole("button", { name: /앱에서 구독하기/ }));
  expect(await screen.findByText("쿠폰 혜택이 바뀌어요.")).toBeInTheDocument();
  expect(mockBuy).toHaveBeenLastCalledWith({ confirmed: false });

  fireEvent.click(screen.getByRole("button", { name: "그래도 구독하기" }));
  await waitFor(() => expect(mockBuy).toHaveBeenLastCalledWith({ confirmed: true }));
  expect(await screen.findByRole("button", { name: /앱에서 구독하기/ })).toBeInTheDocument();
});

// 스토어 가격 단계는 웹 가격표와 다를 수 있다(한국 ₩3,900 단계 없음). 앱에서는 카드가 스토어 값을 그대로 보인다.
it("useStorePlusPrice 는 앱에서 파는 동안 스토어 가격을, 브라우저에서는 null 을 준다", async () => {
  mockProducts.mockResolvedValue({ ok: true, value: [{ productId: "harucut.plus.monthly", displayPrice: "₩4,400", title: "베이직" }] });
  const browser = renderHook(() => useStorePlusPrice());
  await waitFor(() => expect(browser.result.current).toBeNull());
  browser.unmount();
  expect(mockProducts).not.toHaveBeenCalled();

  shell.native = true;
  shell.supports = true;
  const app = renderHook(() => useStorePlusPrice());
  await waitFor(() => expect(app.result.current).toBe("₩4,400"));
});

// /faq 는 답마다 이 훅을 쓴다 — 한 화면에서 스토어 조회는 한 번만 나간다.
it("useStorePlusPrice 를 여럿이 써도 스토어 조회는 한 번이다", async () => {
  shell.native = true;
  shell.supports = true;
  const many = renderHook(() => [useStorePlusPrice(), useStorePlusPrice(), useStorePlusPrice()]);
  await waitFor(() => expect(many.result.current).toEqual(["₩3,900", "₩3,900", "₩3,900"]));
  expect(mockProducts).toHaveBeenCalledTimes(1);
});
