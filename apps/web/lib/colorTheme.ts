import { EVENT_SURFACE_PREFIXES } from "@/lib/eventSurface";
import { nativeSetColorScheme } from "@/lib/nativeBridge";

// localStorage에는 '선호(system/light/dark)'를 저장한다 — 확정된 테마가 아니다.
// 외부(컴포넌트)에 공개하는 표면은 선호 기반 API 와 다크 무대 override, 부트스트랩 스크립트이고,
// 나머지는 이 파일 내부 구현이다.
export const COLOR_THEME_STORAGE_KEY = "harucut-web-color-theme";
const COLOR_THEME_ATTRIBUTE = "data-theme";
const COLOR_THEME_SYSTEM_QUERY = "(prefers-color-scheme: dark)";

const COLOR_THEMES = ["light", "dark"] as const;
export const COLOR_THEME_PREFERENCES = ["system", ...COLOR_THEMES] as const;

type ColorTheme = (typeof COLOR_THEMES)[number];
export type ColorThemePreference = (typeof COLOR_THEME_PREFERENCES)[number];

const DEFAULT_COLOR_THEME: ColorTheme = "light";
const DEFAULT_COLOR_THEME_PREFERENCE: ColorThemePreference = "system";

function isColorTheme(value: string | null | undefined): value is ColorTheme {
  return value === "light" || value === "dark";
}

function isColorThemePreference(
  value: string | null | undefined,
): value is ColorThemePreference {
  return value === "system" || isColorTheme(value);
}

function getSystemColorTheme(): ColorTheme {
  if (typeof window === "undefined" || !window.matchMedia) {
    return DEFAULT_COLOR_THEME;
  }

  return window.matchMedia(COLOR_THEME_SYSTEM_QUERY).matches ? "dark" : "light";
}

function resolveColorThemePreference(
  value: string | null | undefined,
): ColorThemePreference {
  return isColorThemePreference(value) ? value : DEFAULT_COLOR_THEME_PREFERENCE;
}

function resolveEffectiveColorTheme(
  preference: ColorThemePreference,
): ColorTheme {
  return preference === "system" ? getSystemColorTheme() : preference;
}

/** 무대 바탕색. 정본은 globals.css 의 `--background` — 여기와 셸(STAGE_COLORS)이 같은 값을 든다. */
const THEME_COLOR_BY_THEME: Record<ColorTheme, string> = {
  light: "#fafaf7",
  dark: "#0b0b0c",
};

/**
 * `<meta name="theme-color">` 를 지금 테마에 맞춘다.
 *
 * layout.tsx 는 시스템 선호 기준으로 두 개(media 분기)를 심어 두는데, 저장된 선호가 시스템과
 * 다르면 브라우저 주소창·탭바 색이 화면과 어긋난다. 둘 다 같은 값으로 덮어써서 어느 쪽이
 * 골라져도 화면과 같게 한다.
 */
function syncThemeColorMeta(theme: ColorTheme) {
  if (typeof document === "undefined") return;
  document
    .querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
    .forEach((meta) => meta.setAttribute("content", THEME_COLOR_BY_THEME[theme]));
}

/** 저장된 선호를 지금 시스템 상태로 풀어 낸 실제 테마. */
function getEffectiveColorTheme(): ColorTheme {
  return resolveEffectiveColorTheme(readStoredColorThemePreference());
}

/**
 * 어두운 화면(마케팅 무대, 촬영 뷰파인더)이 켜져 있는가.
 *
 * 무대는 자기 색을 직접 칠하므로 `data-theme` 은 그대로 사용자 테마를 따르고, 셸 상태바와
 * theme-color 만 다크로 묶는다. 이 상태를 훅이 아니라 여기서 들어야 시스템 변경·다른 탭
 * 동기화가 들어와도 다크가 라이트로 덮이지 않는다.
 */
let darkStageActive = false;

/** 셸·브라우저 크롬에 알릴 테마. 다크 무대가 켜져 있으면 사용자 테마와 무관하게 다크다. */
function resolveShellColorTheme(theme: ColorTheme): ColorTheme {
  return darkStageActive ? "dark" : theme;
}

/** 다크 무대에 들어가고 나갈 때 부른다 — 호출부는 `hooks/useDarkStage.ts` 하나다. */
export function setDarkStageOverride(active: boolean) {
  darkStageActive = active;
  const shellTheme = resolveShellColorTheme(getEffectiveColorTheme());
  syncThemeColorMeta(shellTheme);
  nativeSetColorScheme(shellTheme);
}

function applyColorTheme(theme: ColorTheme) {
  if (typeof document === "undefined") return;

  const root = document.documentElement;
  root.setAttribute(COLOR_THEME_ATTRIBUTE, theme);
  root.style.colorScheme = theme;

  // 셸 상태바와 브라우저 크롬은 다크 무대가 가로챈다 — 화면이 어두운 동안에는 사용자 테마가
  // 바뀌어도 다크로 남아야 한다.
  const shellTheme = resolveShellColorTheme(theme);
  syncThemeColorMeta(shellTheme);

  // 앱 셸 안이면 네이티브 상태바도 같이 맞춘다. 테마가 실제로 바뀌는 지점이 여기라
  // (선호값 변경·시스템 변경·다른 탭 동기화가 전부 여기로 모인다) 한 번만 걸면 된다.
  // 브라우저에서는 아무 일도 하지 않는다.
  nativeSetColorScheme(shellTheme);
}

export function applyPreferredColorTheme(preference: ColorThemePreference) {
  const theme = resolveEffectiveColorTheme(preference);
  applyColorTheme(theme);
  return theme;
}

export function persistColorThemePreference(preference: ColorThemePreference) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(COLOR_THEME_STORAGE_KEY, preference);
  } catch {
    // 저장소를 막아 둔 브라우저는 접근만으로 던진다. 못 남겨도 이번 화면의 테마는 이미 적용됐다.
  }
}

export function readStoredColorThemePreference() {
  if (typeof window === "undefined") return DEFAULT_COLOR_THEME_PREFERENCE;
  try {
    return resolveColorThemePreference(
      window.localStorage.getItem(COLOR_THEME_STORAGE_KEY),
    );
  } catch {
    // 저장소를 막아 둔 브라우저. 부트스트랩 스크립트도 같은 자리를 try 로 감싼다 — 여기서 던지면
    // 테마 동기화와 다크 무대(촬영 화면)가 예외로 죽는다.
    return DEFAULT_COLOR_THEME_PREFERENCE;
  }
}

export function subscribeSystemColorTheme(
  callback: (theme: ColorTheme) => void,
) {
  if (typeof window === "undefined" || !window.matchMedia) {
    return () => undefined;
  }

  const mediaQueryList = window.matchMedia(COLOR_THEME_SYSTEM_QUERY);
  const handleChange = () => callback(getSystemColorTheme());

  mediaQueryList.addEventListener("change", handleChange);

  return () => {
    mediaQueryList.removeEventListener("change", handleChange);
  };
}

/**
 * 행사 화면 경로의 정규식 — `lib/eventSurface.ts` 의 EVENT_SURFACE_PREFIXES 에서 만든다
 * (`isEventSurfacePath` 와 같은 규칙: 접두사 그 자체이거나 `접두사/` 로 시작).
 */
const EVENT_SURFACE_PATH_PATTERN = `^/(${EVENT_SURFACE_PREFIXES.map((prefix) => prefix.slice(1)).join("|")})(/|$)`;

/**
 * 첫 페인트 전에 테마를 심는 인라인 스크립트.
 *
 * 번들이 아니라 문자열이라 실행될 때는 이 모듈을 못 읽는다. 그래서 저장 키·미디어쿼리·속성 이름·
 * 무대 바탕색·행사 경로를 **이 모듈의 상수에서 문자열로 박아 넣는다** — 손으로 한 벌 더 적지 않는다.
 */
export const COLOR_THEME_BOOTSTRAP_SCRIPT = `(function(){
// 행사 화면은 게시된 행사 테마로 그린다. 개인의 저장된 선호를 심지 않는다.
if (new RegExp(${JSON.stringify(EVENT_SURFACE_PATH_PATTERN)}).test(window.location.pathname)) return;
try {
  var stored = window.localStorage.getItem(${JSON.stringify(COLOR_THEME_STORAGE_KEY)});
  var theme = stored === "dark" || stored === "light"
    ? stored
    : window.matchMedia && window.matchMedia(${JSON.stringify(COLOR_THEME_SYSTEM_QUERY)}).matches
      ? "dark"
      : "light";
  document.documentElement.setAttribute(${JSON.stringify(COLOR_THEME_ATTRIBUTE)}, theme);
  document.documentElement.style.colorScheme = theme;
  var metas = document.querySelectorAll('meta[name="theme-color"]');
  for (var i = 0; i < metas.length; i += 1) {
    metas[i].setAttribute("content", theme === "dark" ? ${JSON.stringify(THEME_COLOR_BY_THEME.dark)} : ${JSON.stringify(THEME_COLOR_BY_THEME.light)});
  }
} catch (error) {
  document.documentElement.setAttribute(${JSON.stringify(COLOR_THEME_ATTRIBUTE)}, "light");
  document.documentElement.style.colorScheme = "light";
}
})();`;
