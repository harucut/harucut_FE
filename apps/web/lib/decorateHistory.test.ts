import {
  backToSelect,
  isResultPending,
  openDecorateFromSelect,
  openResultFromDecorate,
  resetDecorateHistoryForTest,
} from "@/lib/decorateHistory";

/*
  고르기 → 꾸미기(push) → 완성. 완성할 때 고르기·꾸미기가 기록에 남으면 완성 뒤 뒤로가기가 고르기에서 완성으로 되튕겨
  먹지 않는 것처럼 보인다(2026-12-03 Codex 리뷰). 고르기에서 왔으면 한 칸 뒤로 가서 그 자리를 완성으로 바꿔 낀다.
*/
const router = () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() });

beforeEach(() => resetDecorateHistoryForTest());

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
  const r = router();
  openResultFromDecorate(r);
  expect(r.back).not.toHaveBeenCalled();
  expect(r.replace).toHaveBeenCalledWith("/create/result");
  expect(isResultPending()).toBe(false);
});

it("「사진 다시 고르기」는 고르기에서 왔을 때만 기록을 쌓지 않고 되돌아간다", () => {
  const r = router();
  expect(backToSelect(r)).toBe(false);
  openDecorateFromSelect(r);
  expect(backToSelect(r)).toBe(true);
  expect(r.back).toHaveBeenCalledTimes(1);
});
