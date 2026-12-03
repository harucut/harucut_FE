/*
  사진 고르기 → 꾸미기 → 완성의 방문 기록(2026-12-03).

  고르기에서 꾸미기로는 push 다 — 꾸미기에서 뒤로가면 고르기로 돌아와 다시 고른다. 그런데 완성 화면으로 넘어갈 때
  꾸미기만 바꿔 끼우면(replace) 기록에 고르기가 남는다. 완성한 뒤 뒤로가기를 누르면 고르기로 갔다가 ShootSessionBoundary 가
  완성 화면으로 되돌려, 첫 뒤로가기가 먹지 않는 것처럼 보였다(Codex 리뷰). 예전(고르기 → 완성)에는 고르기를 바꿔 끼워 없었다.

  그래서 고르기에서 왔으면 한 칸 **뒤로 가서**(꾸미기를 기록에서 빼고) 고르기 자리를 완성 화면으로 바꿔 낀다. 고르기 화면은
  그 사이 한 번도 그리지 않는다(ShootSessionBoundary 가 resultPending 을 보고 빈 화면으로 넘긴다). 주소로 바로 연
  꾸미기는 뒤에 무엇이 있는지 모르니 예전처럼 꾸미기를 바꿔 낀다.

  「고르기에서 왔다」는 **그 방문 기록 자체**(history.state)에 단다(2026-12-03 릴리스 #642 Codex 리뷰).
  - 모듈 변수로 두면 「사진 다시 고르기」 뒤 앞으로가기나 새로고침으로 돌아온 꾸미기가 그 사실을 잊는다.
  - 주소(?from=select)에 두면 복사·북마크한 주소로 연 꾸미기도 고르기에서 온 줄 알고 뒤로 가 버린다.
  - history.state 는 그 기록과 함께 앞뒤로 움직이고 새로고침에도 남는다. Next(16.4)는 뒤로·앞으로가기와 첫 로드에서
    우리 값을 지키고(preserveCustomHistoryState), 일반 이동에서는 지운다 — 지워졌으면 모르는 것으로 보고 예전처럼 바꿔 낀다.
  resultPending 은 뒤로 한 칸 가는 그 순간에만 쓰는 값이라 모듈 변수로 둔다.
*/

type Router = { push: (href: string) => void; replace: (href: string) => void; back: () => void };

const FROM_SELECT_KEY = "harucutDecorateFromSelect";

/** 고르기가 꾸미기를 막 push 했다. 꾸미기가 뜨면 자기 기록에 표식을 단다(markDecorateEntry). */
let markOnArrival = false;
let resultPending = false;

/** 지금 꾸미기 기록이 고르기 바로 다음에 쌓인 것인가. */
function decorateFromSelect() {
  if (typeof window === "undefined") return false;
  return (window.history.state as Record<string, unknown> | null)?.[FROM_SELECT_KEY] === true;
}

/** 고르기 → 꾸미기. */
export function openDecorateFromSelect(router: Router) {
  markOnArrival = true;
  router.push("/create/decorate");
}

/**
 * 꾸미기 화면이 뜰 때(useEffect) 부른다. 고르기에서 막 왔으면 지금 기록에 표식을 단다. Next 는 새 기록을 화면 효과보다
 * 먼저(useInsertionEffect) 쌓으므로 이때의 history.state 는 꾸미기 기록이다.
 */
export function markDecorateEntry() {
  if (!markOnArrival || typeof window === "undefined") return;
  markOnArrival = false;
  if (window.location.pathname !== "/create/decorate") return;
  window.history.replaceState({ ...(window.history.state as object | null), [FROM_SELECT_KEY]: true }, "");
}

/** 꾸미기의 「사진 다시 고르기」. 고르기에서 왔으면 기록을 쌓지 않고 되돌아간다. 되돌아갔으면 true. */
export function backToSelect(router: Router) {
  if (!decorateFromSelect()) return false;
  router.back();
  return true;
}

/** 꾸미기 → 완성. */
export function openResultFromDecorate(router: Router) {
  if (decorateFromSelect()) {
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
  markOnArrival = false;
  resultPending = false;
}
