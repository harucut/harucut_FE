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
