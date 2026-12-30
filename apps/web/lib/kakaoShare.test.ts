/**
 * 카카오톡으로 바로 보내기(lib/kakaoShare.ts). 공유 창(components/share/PhotoShareSheet.tsx)이 열릴 때 SDK 를 받고,
 * 누름 안에서 링크를 보낸다. 공유 창 시험은 이 모듈을 대역으로 갈아서, 여기 판정은 실행된 적이 없었다.
 *
 * 모듈이 「받는 중」을 기억하므로 시험마다 모듈을 새로 읽는다.
 */
// 이 파일은 import 가 없다 — 모듈로 만들어 최상위 이름(load 등)이 다른 시험 파일과 겹치지 않게 한다.
export {};

const SDK_URL = "https://t1.kakaocdn.net/kakao_js_sdk/2.8.2/kakao.min.js";
const SDK_INTEGRITY = "sha384-zt/G7/KfaRQ9dT/QIkS0ujMtzouJqzuSJcXVQu50x0rl/+mD1dc70AeOejVbMD9E";

const originalKey = process.env.NEXT_PUBLIC_KAKAO_JS_KEY;

async function load(key: string | undefined) {
  if (key === undefined) delete process.env.NEXT_PUBLIC_KAKAO_JS_KEY;
  else process.env.NEXT_PUBLIC_KAKAO_JS_KEY = key;
  jest.resetModules();
  return import("@/lib/kakaoShare");
}

function fakeSdk(initialized = false) {
  let ready = initialized;
  return {
    init: jest.fn(() => { ready = true; }),
    isInitialized: jest.fn(() => ready),
    Share: { sendScrap: jest.fn() },
  };
}

const sdkScripts = () => Array.from(document.head.querySelectorAll<HTMLScriptElement>(`script[src="${SDK_URL}"]`));

afterEach(() => {
  delete window.Kakao;
  sdkScripts().forEach((script) => script.remove());
});

afterAll(() => {
  if (originalKey === undefined) delete process.env.NEXT_PUBLIC_KAKAO_JS_KEY;
  else process.env.NEXT_PUBLIC_KAKAO_JS_KEY = originalKey;
});

describe("SDK 받기", () => {
  it.each([["없음", undefined], ["빈 글자", ""], ["빈칸뿐", "   "]])("키가 %s 이면 스크립트를 넣지 않고 null — 예전 길(공유 창)로 간다", async (_label, key) => {
    const { loadKakaoSdk } = await load(key);

    await expect(loadKakaoSdk()).resolves.toBeNull();
    expect(sdkScripts()).toHaveLength(0);
  });

  it("고정한 판·무결성 값으로 스크립트를 한 번만 넣고, 받으면 앞뒤 빈칸을 뗀 키로 초기화한다", async () => {
    const { loadKakaoSdk } = await load("  js-key  ");

    const first = loadKakaoSdk();
    const second = loadKakaoSdk();
    expect(second).toBe(first);
    const scripts = sdkScripts();
    expect(scripts).toHaveLength(1);
    expect(scripts[0].integrity).toBe(SDK_INTEGRITY);
    expect(scripts[0].crossOrigin).toBe("anonymous");
    expect(scripts[0].async).toBe(true);

    const sdk = fakeSdk();
    window.Kakao = sdk;
    scripts[0].onload?.(new Event("load"));

    await expect(first).resolves.toBe(sdk);
    expect(sdk.init).toHaveBeenCalledTimes(1);
    expect(sdk.init).toHaveBeenCalledWith("js-key");
  });

  it("이미 올라와 있고 초기화된 SDK 는 스크립트도 초기화도 다시 하지 않는다", async () => {
    const sdk = fakeSdk(true);
    window.Kakao = sdk;
    const { loadKakaoSdk } = await load("js-key");

    await expect(loadKakaoSdk()).resolves.toBe(sdk);
    expect(sdk.init).not.toHaveBeenCalled();
    expect(sdkScripts()).toHaveLength(0);
  });

  it("올라와 있지만 초기화 전이면 초기화만 한다", async () => {
    const sdk = fakeSdk(false);
    window.Kakao = sdk;
    const { loadKakaoSdk } = await load("js-key");

    await expect(loadKakaoSdk()).resolves.toBe(sdk);
    expect(sdk.init).toHaveBeenCalledWith("js-key");
    expect(sdkScripts()).toHaveLength(0);
  });

  it("스크립트는 받았는데 window.Kakao 가 없으면 null", async () => {
    const { loadKakaoSdk } = await load("js-key");
    const pending = loadKakaoSdk();

    sdkScripts()[0].onload?.(new Event("load"));

    await expect(pending).resolves.toBeNull();
  });

  it("초기화가 던지면(등록 안 된 도메인 등) null", async () => {
    const sdk = fakeSdk();
    sdk.init.mockImplementation(() => { throw new Error("invalid key"); });
    window.Kakao = sdk;
    const { loadKakaoSdk } = await load("js-key");

    await expect(loadKakaoSdk()).resolves.toBeNull();

    // 한 번 실패했다고 새로고침 전까지 굳지 않는다 — 다음에 부르면 다시 초기화해 본다.
    sdk.init.mockImplementation(() => undefined);
    await expect(loadKakaoSdk()).resolves.toBe(sdk);
    expect(sdk.init).toHaveBeenCalledTimes(2);
  });

  it("받지 못하면 null 이고, 다음에 부르면 다시 받으러 간다", async () => {
    const { loadKakaoSdk } = await load("js-key");
    const first = loadKakaoSdk();
    const firstScript = sdkScripts()[0];

    (firstScript.onerror as (event: Event) => void)(new Event("error"));

    await expect(first).resolves.toBeNull();
    const second = loadKakaoSdk();
    expect(second).not.toBe(first);
    expect(sdkScripts()).toHaveLength(2);

    const sdk = fakeSdk();
    window.Kakao = sdk;
    sdkScripts()[1].onload?.(new Event("load"));
    await expect(second).resolves.toBe(sdk);
  });
});

describe("링크 보내기", () => {
  it("SDK 가 없으면 false", async () => {
    const { sendLinkToKakao } = await load("js-key");

    expect(sendLinkToKakao("https://www.harucut.com/s/abc")).toBe(false);
  });

  it("초기화 전이면 보내지 않고 false", async () => {
    const sdk = fakeSdk(false);
    window.Kakao = sdk;
    const { sendLinkToKakao } = await load("js-key");

    expect(sendLinkToKakao("https://www.harucut.com/s/abc")).toBe(false);
    expect(sdk.Share.sendScrap).not.toHaveBeenCalled();
  });

  it("초기화돼 있으면 받는 사람 페이지 주소를 스크랩 공유로 넘기고 true", async () => {
    const sdk = fakeSdk(true);
    window.Kakao = sdk;
    const { sendLinkToKakao } = await load("js-key");

    expect(sendLinkToKakao("https://www.harucut.com/s/abc")).toBe(true);
    expect(sdk.Share.sendScrap).toHaveBeenCalledWith({ requestUrl: "https://www.harucut.com/s/abc" });
  });

  it("SDK 가 던지면 false — 부르는 쪽이 공유 창으로 돌린다", async () => {
    const sdk = fakeSdk(true);
    sdk.Share.sendScrap.mockImplementation(() => { throw new Error("popup blocked"); });
    window.Kakao = sdk;
    const { sendLinkToKakao } = await load("js-key");

    expect(sendLinkToKakao("https://www.harucut.com/s/abc")).toBe(false);
  });
});
