/*
  사진 고르기 → 꾸미기 → 완성의 방문 기록(2026-12-03).

  고르기에서 꾸미기로는 push 다 — 꾸미기에서 뒤로가면 고르기로 돌아와 다시 고른다. 그런데 완성 화면으로 넘어갈 때
  꾸미기만 바꿔 끼우면(replace) 기록에 고르기가 남는다. 완성한 뒤 뒤로가기를 누르면 고르기로 갔다가 ShootSessionBoundary 가
  완성 화면으로 되돌려, 첫 뒤로가기가 먹지 않는 것처럼 보였다(Codex 리뷰). 예전(고르기 → 완성)에는 고르기를 바꿔 끼워 없었다.

  그래서 고르기에서 왔으면 한 칸 **뒤로 가서**(꾸미기를 기록에서 빼고) 고르기 자리를 완성 화면으로 바꿔 낀다. 고르기 화면은
  그 사이 한 번도 그리지 않는다(ShootSessionBoundary 가 resultPending 을 보고 빈 화면으로 넘긴다). 주소로 바로 열었거나
  새로고침한 꾸미기는 뒤에 무엇이 있는지 모르니 예전처럼 꾸미기를 바꿔 낀다.

  같은 탭의 한 흐름에서만 쓰는 값이라 모듈 변수로 둔다(새로고침하면 사라지는 것이 맞다).
*/

type Router = { push: (href: string) => void; replace: (href: string) => void; back: () => void };

let decorateFromSelect = false;
let resultPending = false;

/** 고르기 → 꾸미기. */
export function openDecorateFromSelect(router: Router) {
  decorateFromSelect = true;
  router.push("/create/decorate");
}

/** 꾸미기의 「사진 다시 고르기」. 고르기에서 왔으면 기록을 쌓지 않고 되돌아간다. 되돌아갔으면 true. */
export function backToSelect(router: Router) {
  if (!decorateFromSelect) return false;
  decorateFromSelect = false;
  router.back();
  return true;
}

/** 꾸미기 → 완성. */
export function openResultFromDecorate(router: Router) {
  if (decorateFromSelect) {
    decorateFromSelect = false;
    resultPending = true;
    router.back();
    return;
  }
  router.replace("/create/result");
}

/** 고르기 화면에 돌아왔는데 실은 완성 화면으로 가는 길인가. */
export function isResultPending() {
  return resultPending;
}

export function clearResultPending() {
  resultPending = false;
}

/** 시험용. */
export function resetDecorateHistoryForTest() {
  decorateFromSelect = false;
  resultPending = false;
}
