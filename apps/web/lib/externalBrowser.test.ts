import { detectInAppBrowser, openInExternalBrowser } from "@/lib/externalBrowser";

/** jsdom 은 `location.replace` 를 바꿔 끼울 수 없게 막아 둔다. 안쪽 구현을 가로채 풀어 놓은 주소를 받는다. */
type Target = { scheme: string; host: string; path: string[]; query: string | null; fragment: string | null };
function captureNavigations() {
  const symbol = Object.getOwnPropertySymbols(window.location).find((s) => String(s).includes("impl"));
  if (!symbol) throw new Error("jsdom Location 구현을 찾지 못했다");
  const impl = (window.location as unknown as Record<symbol, { _locationObjectNavigate: (url: Target) => void }>)[symbol];
  const spy = jest.spyOn(impl, "_locationObjectNavigate").mockImplementation(() => {});
  return () => spy.mock.calls.map(([url]) => url);
}

const HREF = "https://www.harucut.com/e/wedding-1027?a=1";

afterEach(() => jest.restoreAllMocks());

describe("detectInAppBrowser", () => {
  it.each([
    ["Mozilla/5.0 (Linux; Android 14) KAKAOTALK 10.0", "kakao"],
    ["Mozilla/5.0 (iPhone) Mobile Safari Line/13.0.0", "line"],
    ["Mozilla/5.0 (Linux; Android 14; wv) Chrome/120.0 Mobile Safari/537.36 Instagram 300.0", "other"],
    ["Mozilla/5.0 (Linux; Android 14; wv) NAVER(inapp; search; 2000; 12.0.0)", "other"],
    ["Mozilla/5.0 (Linux; Android 14; wv) BAND/20.0", "other"],
    // 우리 앱 셸은 인앱 브라우저가 아니다.
    ["Mozilla/5.0 (Linux; Android 14; wv) Instagram HarucutApp/1.0", null],
    // `line`·`band` 가 낱말 속에 들어 있는 것은 보지 않는다.
    ["Mozilla/5.0 (Linux; Android 14) Chrome/120.0 Mobile Safari/537.36 Offliner", null],
    ["Mozilla/5.0 (Linux; Android 14; wv) bandapp", null],
    ["Mozilla/5.0 (Macintosh) Chrome/120.0 Safari/537.36", null],
  ])("%s → %s", (userAgent, kind) => {
    expect(detectInAppBrowser(userAgent)).toBe(kind);
  });
});

describe("openInExternalBrowser", () => {
  it("카카오톡은 주소를 통째로 실어 카카오 탈출 주소로 보낸다", () => {
    const navigations = captureNavigations();
    expect(openInExternalBrowser(HREF, "Mozilla/5.0 (Linux; Android 14) KAKAOTALK 10.0")).toBe(true);
    expect(navigations()).toEqual([
      expect.objectContaining({ scheme: "kakaotalk", host: "web", path: ["openExternal"], query: `url=${encodeURIComponent(HREF)}` }),
    ]);
  });

  it("라인은 같은 주소에 openExternalBrowser=1 을 붙인다", () => {
    const navigations = captureNavigations();
    expect(openInExternalBrowser(HREF, "Mozilla/5.0 (iPhone) Mobile Safari Line/13.0.0")).toBe(true);
    expect(navigations()).toEqual([
      expect.objectContaining({ scheme: "https", host: "www.harucut.com", query: "a=1&openExternalBrowser=1" }),
    ]);
  });

  it("안드로이드의 그 밖의 인앱 브라우저는 크롬 intent 주소로 보낸다", () => {
    const navigations = captureNavigations();
    expect(openInExternalBrowser(HREF, "Mozilla/5.0 (Linux; Android 14; wv) Instagram 300.0")).toBe(true);
    expect(navigations()).toEqual([
      expect.objectContaining({
        scheme: "intent",
        host: "www.harucut.com",
        path: ["e", "wedding-1027"],
        query: "a=1",
        fragment: `Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(HREF)};end`,
      }),
    ]);
  });

  // 열 방법을 모른다 — 호출부가 링크 복사를 안내한다.
  it.each([
    ["iOS 인앱 브라우저", "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148 Instagram 300.0"],
    ["일반 브라우저", "Mozilla/5.0 (Macintosh) Chrome/120.0 Safari/537.36"],
  ])("%s 에서는 아무 데도 보내지 않고 false 를 준다", (_case, userAgent) => {
    const navigations = captureNavigations();
    expect(openInExternalBrowser(HREF, userAgent)).toBe(false);
    expect(navigations()).toEqual([]);
  });
});
