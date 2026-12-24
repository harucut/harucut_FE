import {
  backToSelect,
  isResultPending,
  markDecorateEntry,
  openDecorateFromSelect,
  openResultFromDecorate,
  resetDecorateHistoryForTest,
} from "@/lib/decorateHistory";

/*
  고르기 → 꾸미기(push) → 완성. 완성할 때 고르기·꾸미기가 기록에 남으면 완성 뒤 뒤로가기가 고르기에서 완성으로 되튕겨
  먹지 않는 것처럼 보인다(2026-12-03 Codex 리뷰). 고르기에서 왔으면 한 칸 뒤로 가서 그 자리를 완성으로 바꿔 낀다.
*/
// push 하면 새 기록이 쌓이고, 꾸미기 화면이 뜨며 표식을 단다 — 브라우저와 꾸미기 화면처럼.
const router = () => ({
  push: jest.fn((href: string) => {
    window.history.pushState(null, "", href);
    markDecorateEntry();
  }),
  replace: jest.fn(),
  back: jest.fn(),
});

beforeEach(() => {
  resetDecorateHistoryForTest();
  window.history.replaceState(null, "", "/create/select");
});

it("고르기에서 온 꾸미기는 한 칸 뒤로 가서 완성으로 바꿔 낀다", () => {
  const r = router();
  openDecorateFromSelect(r);
  expect(r.push).toHaveBeenCalledWith("/create/decorate");

  openResultFromDecorate(r);
  expect(r.back).toHaveBeenCalledTimes(1);
  expect(r.replace).not.toHaveBeenCalled();
  expect(isResultPending()).toBe(true);
});

it("주소로 바로 연 꾸미기는 뒤를 모르니 꾸미기를 완성으로 바꿔 낀다", () => {
  window.history.replaceState(null, "", "/create/decorate");
  const r = router();
  openResultFromDecorate(r);
  expect(r.back).not.toHaveBeenCalled();
  expect(r.replace).toHaveBeenCalledWith("/create/result");
  expect(isResultPending()).toBe(false);
});

it("「사진 다시 고르기」는 고르기에서 왔을 때만 기록을 쌓지 않고 되돌아간다", () => {
  window.history.replaceState(null, "", "/create/decorate");
  const r = router();
  expect(backToSelect(r)).toBe(false);
  openDecorateFromSelect(r);
  expect(backToSelect(r)).toBe(true);
  expect(r.back).toHaveBeenCalledTimes(1);
});

it("앞으로가기·새로고침으로 돌아온 꾸미기도 고르기에서 왔다는 것을 기억한다 — 표식은 그 기록에 있다", () => {
  const r = router();
  openDecorateFromSelect(r);
  // 뒤로 갔다가 앞으로가기, 또는 새로고침 — 모듈 상태는 없고 그 기록의 state 만 남는다.
  resetDecorateHistoryForTest();
  openResultFromDecorate(r);
  expect(r.back).toHaveBeenCalledTimes(1);
  expect(r.replace).not.toHaveBeenCalled();
  expect(isResultPending()).toBe(true);
});

it("복사·북마크한 주소로 연 꾸미기(표식 없는 새 기록)는 뒤로 가지 않고 완성으로 바꿔 낀다", () => {
  const r = router();
  openDecorateFromSelect(r);
  // 같은 주소지만 새로 쌓인 기록이다.
  window.history.pushState(null, "", "/create/decorate");
  expect(backToSelect(r)).toBe(false);
  openResultFromDecorate(r);
  expect(r.back).not.toHaveBeenCalled();
  expect(r.replace).toHaveBeenCalledWith("/create/result");
});

// 3차 정리(2026-12-25) — 실행된 적 없던 갈래를 지금 동작 그대로 묶는다.
it("꾸미기가 아닌 화면에서 불리면 표식을 달지 않고, 그 한 번으로 기회는 끝난다", () => {
  // push 가 주소를 바꾸기 전에(또는 다른 화면으로 튕긴 뒤) 효과가 먼저 돈 경우.
  const r = { push: jest.fn(), replace: jest.fn(), back: jest.fn() };
  openDecorateFromSelect(r);

  markDecorateEntry();
  expect(window.location.pathname).toBe("/create/select");
  expect(window.history.state).toBeNull();

  // 뒤늦게 꾸미기에 닿아도 표식은 없다 — 뒤를 모르는 꾸미기로 다룬다.
  window.history.pushState(null, "", "/create/decorate");
  markDecorateEntry();
  expect(window.history.state).toBeNull();
  expect(backToSelect(r)).toBe(false);
  expect(r.back).not.toHaveBeenCalled();
});

it("표식을 달 때 그 기록에 있던 다른 값은 남긴다", () => {
  const r = {
    push: jest.fn((href: string) => window.history.pushState({ __NA: true, tree: ["x"] }, "", href)),
    replace: jest.fn(),
    back: jest.fn(),
  };
  openDecorateFromSelect(r);
  markDecorateEntry();
  expect(window.history.state).toEqual({ __NA: true, tree: ["x"], harucutDecorateFromSelect: true });
  expect(backToSelect(r)).toBe(true);
  expect(r.back).toHaveBeenCalledTimes(1);
});

it("완성으로 가는 길 표시는 고르기 화면이 걷을 때까지 남고, 걷으면 꺼진다", async () => {
  const { clearResultPending } = await import("@/lib/decorateHistory");
  const r = router();
  openDecorateFromSelect(r);
  openResultFromDecorate(r);
  expect(isResultPending()).toBe(true);
  expect(isResultPending()).toBe(true);

  clearResultPending();
  expect(isResultPending()).toBe(false);
});
