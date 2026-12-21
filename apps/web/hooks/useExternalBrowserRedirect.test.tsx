import { renderHook, waitFor } from "@testing-library/react";
import { useExternalBrowserRedirect } from "@/hooks/useExternalBrowserRedirect";

/**
 * jsdom 은 실제 이동을 하지 않고 「Not implemented: navigation」을 기록한다. 그 기록으로
 * 훅이 외부 브라우저 전환(location.replace)을 시도했는지 본다.
 */
function navigationAttempts(spy: jest.SpyInstance) {
  return spy.mock.calls.filter((call) => String(call[0]?.message ?? call[0]).includes("navigation")).length;
}

/**
 * 어디로 보내려 했는지까지 본다. jsdom 은 `location.replace` 를 바꿔 끼울 수 없게 막아 두어서,
 * 그 안쪽 구현(`_locationObjectNavigate`)을 가로채 **풀어 놓은 주소**를 받는다.
 */
type Target = { scheme: string; host: string; path: string[]; query: string | null; fragment: string | null };
function captureNavigations() {
  const symbol = Object.getOwnPropertySymbols(window.location).find((s) => String(s).includes("impl"));
  if (!symbol) throw new Error("jsdom Location 구현을 찾지 못했다");
  const impl = (window.location as unknown as Record<symbol, { _locationObjectNavigate: (url: Target) => void }>)[symbol];
  const spy = jest.spyOn(impl, "_locationObjectNavigate").mockImplementation(() => {});
  return () => spy.mock.calls.map(([url]) => url);
}

const ANDROID_INSTAGRAM =
  "Mozilla/5.0 (Linux; Android 14; SM-S911N; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0 Mobile Safari/537.36 Instagram 300.0";
const IOS_INSTAGRAM =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 300.0";

describe("useExternalBrowserRedirect", () => {
  const originalUA = navigator.userAgent;

  function setUserAgent(value: string) {
    Object.defineProperty(window.navigator, "userAgent", { value, configurable: true });
  }

  afterEach(() => {
    setUserAgent(originalUA);
    window.history.replaceState({}, "", "/");
    jest.restoreAllMocks();
  });

  it("카카오톡 인앱 브라우저에서는 외부 브라우저로 내보낸다", () => {
    const errors = jest.spyOn(console, "error").mockImplementation(() => {});
    setUserAgent("Mozilla/5.0 (Linux; Android 14) KAKAOTALK 10.0");
    window.history.replaceState({}, "", "/e/wedding-1027");
    renderHook(() => useExternalBrowserRedirect());
    expect(navigationAttempts(errors)).toBeGreaterThan(0);
  });

  // 결과 토큰은 fragment 에 있다. intent:// 는 보존을 장담할 수 없고, 카카오 탈출은 링크 전체를
  // ?url= 에 싣는다(R5 16절). 결과 화면은 인앱 브라우저 안에서도 동작한다.
  it("결과 수령(/r)에서는 내보내지 않는다", () => {
    const errors = jest.spyOn(console, "error").mockImplementation(() => {});
    setUserAgent("Mozilla/5.0 (Linux; Android 14) KAKAOTALK 10.0");
    window.history.replaceState({}, "", `/r#${"A".repeat(43)}`);
    renderHook(() => useExternalBrowserRedirect());
    expect(navigationAttempts(errors)).toBe(0);
  });

  it("카카오톡에서는 지금 주소를 통째로 실어 카카오 탈출 주소로 보낸다", () => {
    const navigations = captureNavigations();
    setUserAgent("Mozilla/5.0 (Linux; Android 14) KAKAOTALK 10.0");
    window.history.replaceState({}, "", "/e/wedding-1027?a=1");
    renderHook(() => useExternalBrowserRedirect());
    expect(navigations()).toEqual([
      expect.objectContaining({
        scheme: "kakaotalk",
        host: "web",
        path: ["openExternal"],
        query: `url=${encodeURIComponent("http://localhost/e/wedding-1027?a=1")}`,
      }),
    ]);
  });

  it("라인에서는 같은 주소에 openExternalBrowser=1 을 붙여 다시 연다", () => {
    const navigations = captureNavigations();
    setUserAgent("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Mobile Safari/537.36 Line/13.0.0");
    window.history.replaceState({}, "", "/e/wedding-1027?a=1");
    renderHook(() => useExternalBrowserRedirect());
    expect(navigations()).toEqual([
      expect.objectContaining({
        scheme: "http",
        host: "localhost",
        path: ["e", "wedding-1027"],
        query: "a=1&openExternalBrowser=1",
      }),
    ]);
  });

  // 다시 열린 문서가 또 내보내면 끝없이 돈다.
  it("openExternalBrowser=1 이 붙어 있으면 다시 내보내지 않는다", () => {
    const navigations = captureNavigations();
    setUserAgent("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Mobile Safari/537.36 Line/13.0.0");
    window.history.replaceState({}, "", "/e/wedding-1027?openExternalBrowser=1");
    renderHook(() => useExternalBrowserRedirect());
    expect(navigations()).toEqual([]);
  });

  /*
    지금 동작을 고정해 둔 것이다 — 이 훅의 라인 판별은 `line` 이 들어 있기만 하면 참이다
    (lib/externalBrowser.ts 는 `line/`·` line ` 만 본다). 어느 쪽으로 맞출지는 정해지지 않았다.
  */
  it("UA 에 line 이 들어 있기만 해도 라인으로 본다", () => {
    const navigations = captureNavigations();
    setUserAgent("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36 Offline/1.0");
    window.history.replaceState({}, "", "/e/wedding-1027");
    renderHook(() => useExternalBrowserRedirect());
    expect(navigations()).toEqual([expect.objectContaining({ scheme: "http", query: "openExternalBrowser=1" })]);
  });

  it("안드로이드 인앱 브라우저에서는 크롬 intent 주소로 보낸다", () => {
    const navigations = captureNavigations();
    setUserAgent(ANDROID_INSTAGRAM);
    window.history.replaceState({}, "", "/e/wedding-1027?a=1");
    renderHook(() => useExternalBrowserRedirect());
    expect(navigations()).toEqual([
      expect.objectContaining({
        scheme: "intent",
        host: "localhost",
        path: ["e", "wedding-1027"],
        query: "a=1",
        fragment: `Intent;scheme=http;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent("http://localhost/e/wedding-1027?a=1")};end`,
      }),
    ]);
  });

  it("iOS 인앱 브라우저에서는 주소를 복사하고 안내한 뒤 Safari 를 연다", async () => {
    const navigations = captureNavigations();
    const writeText = jest.fn(async () => undefined);
    Object.defineProperty(window.navigator, "clipboard", { value: { writeText }, configurable: true });
    Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
    const alert = jest.spyOn(window, "alert").mockImplementation(() => {});
    setUserAgent(IOS_INSTAGRAM);
    window.history.replaceState({}, "", "/e/wedding-1027");
    try {
      renderHook(() => useExternalBrowserRedirect());
      await waitFor(() => expect(navigations()).toHaveLength(1));
      expect(writeText).toHaveBeenCalledWith("http://localhost/e/wedding-1027");
      expect(alert).toHaveBeenCalledWith(
        'URL이 클립보드에 복사되었어요.\n\n아래에서 Safari가 열리면 주소창을 길게 눌러 "붙여넣기 및 이동"을 선택해 주세요.',
      );
      expect(navigations()).toEqual([expect.objectContaining({ scheme: "x-web-search", host: "", path: [] })]);
    } finally {
      Reflect.deleteProperty(window.navigator, "clipboard");
      Reflect.deleteProperty(window, "isSecureContext");
    }
  });

  // 복사가 안 돼도(클립보드도 execCommand 도 없는 문서) 안내와 Safari 열기는 그대로 한다.
  it("iOS 에서 복사에 실패해도 안내하고 Safari 를 연다", async () => {
    const navigations = captureNavigations();
    const alert = jest.spyOn(window, "alert").mockImplementation(() => {});
    setUserAgent(IOS_INSTAGRAM);
    window.history.replaceState({}, "", "/e/wedding-1027");
    renderHook(() => useExternalBrowserRedirect());
    await waitFor(() => expect(navigations()).toHaveLength(1));
    expect(alert).toHaveBeenCalledTimes(1);
    expect(navigations()).toEqual([expect.objectContaining({ scheme: "x-web-search" })]);
  });

  // 네이버 웨일처럼 UA 에 앱 이름이 들어 있어도 일반 브라우저면 내보내지 않는다(이 훅만 거른다).
  it("앱 이름이 든 UA 라도 일반 브라우저면 내보내지 않는다", () => {
    const navigations = captureNavigations();
    setUserAgent("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36 NAVER-search");
    window.history.replaceState({}, "", "/e/wedding-1027");
    renderHook(() => useExternalBrowserRedirect());
    expect(navigations()).toEqual([]);
  });

  // 이 훅의 밴드 판별은 `band` 가 들어 있기만 하면 참이다(lib 는 `band/`).
  it("UA 에 band 가 들어 있는 인앱 브라우저도 내보낸다", () => {
    const navigations = captureNavigations();
    setUserAgent("Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 Mobile bandapp");
    window.history.replaceState({}, "", "/e/wedding-1027");
    renderHook(() => useExternalBrowserRedirect());
    expect(navigations()).toEqual([expect.objectContaining({ scheme: "intent" })]);
  });

  it.each([
    ["UA 토큰", "Mozilla/5.0 (Linux; Android 14; wv) Instagram HarucutApp/1.0", false],
    ["심어 둔 전역", ANDROID_INSTAGRAM, true],
  ])("우리 앱 셸(%s)에서는 내보내지 않는다", (_case, userAgent, planted) => {
    const navigations = captureNavigations();
    setUserAgent(userAgent);
    if (planted) window.__HARUCUT_NATIVE__ = { platform: "android", version: 7 };
    window.history.replaceState({}, "", "/e/wedding-1027");
    try {
      renderHook(() => useExternalBrowserRedirect());
      expect(navigations()).toEqual([]);
    } finally {
      delete window.__HARUCUT_NATIVE__;
    }
  });
});
