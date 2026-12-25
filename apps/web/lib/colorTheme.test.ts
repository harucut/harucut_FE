import {
  COLOR_THEME_PREFERENCES,
  COLOR_THEME_STORAGE_KEY,
  applyPreferredColorTheme,
  persistColorThemePreference,
  readStoredColorThemePreference,
  setDarkStageOverride,
  subscribeSystemColorTheme,
} from "@/lib/colorTheme";

/*
  저장되는 것은 「선호」(system/light/dark)다. 키와 값은 첫 페인트 전 부트스트랩 스크립트와
  다른 탭이 같이 읽는다 — 이름이나 값이 바뀌면 고른 테마가 새로고침에서 풀린다.
*/
type Listener = () => void;

/** jsdom 에는 matchMedia 가 없다. 시스템이 다크인지와 변경 알림만 흉내 낸다. */
function installMatchMedia(dark: boolean) {
  const listeners = new Set<Listener>();
  const list = {
    matches: dark,
    addEventListener: jest.fn((_type: string, listener: Listener) => listeners.add(listener)),
    removeEventListener: jest.fn((_type: string, listener: Listener) => listeners.delete(listener)),
  };
  const matchMedia = jest.fn(() => list);
  Object.defineProperty(window, "matchMedia", { configurable: true, value: matchMedia });
  return {
    list,
    matchMedia,
    setDark(next: boolean) {
      list.matches = next;
      listeners.forEach((listener) => listener());
    },
    count: () => listeners.size,
  };
}

function themeColors() {
  return Array.from(document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')).map((meta) => meta.getAttribute("content"));
}

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.style.colorScheme = "";
  document.head.innerHTML = `
    <meta name="theme-color" media="(prefers-color-scheme: light)" content="#fafaf7" />
    <meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0b0b0c" />
  `;
  Object.defineProperty(window, "matchMedia", { configurable: true, value: undefined });
  setDarkStageOverride(false);
});

afterEach(() => jest.restoreAllMocks());

it("고를 수 있는 선호는 system·light·dark 셋이고 저장 키는 고정이다", () => {
  expect(COLOR_THEME_PREFERENCES).toEqual(["system", "light", "dark"]);
  expect(COLOR_THEME_STORAGE_KEY).toBe("harucut-web-color-theme");
});

describe("선호를 남기고 읽기", () => {
  it.each(["system", "light", "dark"] as const)("%s 를 글자 그대로 남기고 그대로 읽는다", (preference) => {
    persistColorThemePreference(preference);
    expect(window.localStorage.getItem("harucut-web-color-theme")).toBe(preference);
    expect(readStoredColorThemePreference()).toBe(preference);
  });

  it.each([["없음", null], ["모르는 값", "sepia"], ["대문자", "Dark"], ["빈 글자", ""], ["JSON 으로 감싼 값", '"dark"']])(
    "저장된 값이 %s 이면 system 으로 읽는다",
    (_label, stored) => {
      if (stored !== null) window.localStorage.setItem("harucut-web-color-theme", stored);
      expect(readStoredColorThemePreference()).toBe("system");
    },
  );

  it("저장소가 던져도 남기기는 조용히 넘어가고 읽기는 system 이다", () => {
    jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    jest.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    expect(() => persistColorThemePreference("dark")).not.toThrow();
    expect(readStoredColorThemePreference()).toBe("system");
  });
});

describe("테마 적용", () => {
  it.each([
    ["light", "light", "#fafaf7"],
    ["dark", "dark", "#0b0b0c"],
  ] as const)("%s 는 data-theme·color-scheme·theme-color 둘 다를 맞춘다", (preference, theme, color) => {
    expect(applyPreferredColorTheme(preference)).toBe(theme);
    expect(document.documentElement.getAttribute("data-theme")).toBe(theme);
    expect(document.documentElement.style.colorScheme).toBe(theme);
    expect(themeColors()).toEqual([color, color]);
  });

  it("system 은 matchMedia 가 없으면 라이트다", () => {
    expect(applyPreferredColorTheme("system")).toBe("light");
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
  });

  it.each([[true, "dark"], [false, "light"]] as const)("system 은 시스템이 다크(%s)이면 %s", (dark, theme) => {
    const media = installMatchMedia(dark);
    expect(applyPreferredColorTheme("system")).toBe(theme);
    expect(media.matchMedia).toHaveBeenCalledWith("(prefers-color-scheme: dark)");
  });

  it("적용은 선호를 저장하지 않는다(저장은 따로 부른다)", () => {
    applyPreferredColorTheme("dark");
    expect(window.localStorage.getItem("harucut-web-color-theme")).toBeNull();
  });

  it("다크 무대가 켜져 있으면 data-theme 은 사용자 테마, theme-color 만 다크다", () => {
    setDarkStageOverride(true);
    expect(themeColors()).toEqual(["#0b0b0c", "#0b0b0c"]);

    expect(applyPreferredColorTheme("light")).toBe("light");
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(themeColors()).toEqual(["#0b0b0c", "#0b0b0c"]);

    // 무대를 나오면 저장된 선호로 돌아간다.
    persistColorThemePreference("light");
    setDarkStageOverride(false);
    expect(themeColors()).toEqual(["#fafaf7", "#fafaf7"]);
  });
});

describe("시스템 테마 구독", () => {
  it("matchMedia 가 없으면 아무것도 걸지 않고, 해제는 불러도 된다", () => {
    const callback = jest.fn();
    const unsubscribe = subscribeSystemColorTheme(callback);
    expect(unsubscribe()).toBeUndefined();
    expect(callback).not.toHaveBeenCalled();
  });

  it("시스템이 바뀔 때마다 그때의 테마로 알리고, 해제하면 멈춘다", () => {
    const media = installMatchMedia(false);
    const callback = jest.fn();

    const unsubscribe = subscribeSystemColorTheme(callback);
    expect(media.list.addEventListener).toHaveBeenCalledWith("change", expect.any(Function));
    expect(callback).not.toHaveBeenCalled();

    media.setDark(true);
    media.setDark(false);
    expect(callback.mock.calls).toEqual([["dark"], ["light"]]);

    unsubscribe();
    expect(media.count()).toBe(0);
    media.setDark(true);
    expect(callback).toHaveBeenCalledTimes(2);
  });
});
