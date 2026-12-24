import {
  clearSocialLoginProvider,
  consumeSocialLoginRedirect,
  hasSocialLoginReactivated,
  markSocialLoginReactivated,
  persistSocialLoginProvider,
  persistSocialLoginRedirect,
  readSocialLoginProvider,
} from "@/lib/socialLoginRedirect";

// 저장 키는 소셜 인가를 다녀오는 동안 탭에 남는 값이다 — 이름이 바뀌면 왕복 중이던 로그인이 돌아올 곳을 잃는다.
const REDIRECT_KEY = "social-login-redirect";
const PROVIDER_KEY = "social-login-provider";
const REACTIVATED_KEY = "social-login-reactivated";

beforeEach(() => sessionStorage.clear());

describe("돌아올 곳", () => {
  it("안전한 내부 경로만 남기고, 꺼낼 때 지운다", () => {
    persistSocialLoginRedirect("/mypage?tab=1");
    expect(sessionStorage.getItem(REDIRECT_KEY)).toBe("/mypage?tab=1");

    expect(consumeSocialLoginRedirect()).toBe("/mypage?tab=1");
    expect(sessionStorage.getItem(REDIRECT_KEY)).toBeNull();
    expect(consumeSocialLoginRedirect()).toBeNull();
  });

  it.each([
    ["바깥 주소", "https://evil.example"],
    ["프로토콜 상대 주소", "//evil.example"],
    ["로그인 화면", "/login"],
    ["없음", null],
    ["생략", undefined],
    ["빈 글자", ""],
  ])("%s 이면 남기지 않고, 앞서 남긴 값도 지운다", (_label, candidate) => {
    sessionStorage.setItem(REDIRECT_KEY, "/history");
    persistSocialLoginRedirect(candidate);
    expect(sessionStorage.getItem(REDIRECT_KEY)).toBeNull();
  });

  it("저장소 값이 손으로 바뀌어 있어도 안전한 경로만 돌려주고, 그 값은 지운다", () => {
    sessionStorage.setItem(REDIRECT_KEY, "//evil.example/path");
    expect(consumeSocialLoginRedirect()).toBeNull();
    expect(sessionStorage.getItem(REDIRECT_KEY)).toBeNull();
  });
});

describe("어느 제공자였는지", () => {
  it.each(["google", "kakao", "naver", "apple"] as const)("%s 를 남기고 지우지 않은 채 읽는다", (provider) => {
    persistSocialLoginProvider(provider);
    expect(sessionStorage.getItem(PROVIDER_KEY)).toBe(provider);
    expect(readSocialLoginProvider()).toBe(provider);
    expect(readSocialLoginProvider()).toBe(provider);
  });

  it.each([["모르는 제공자", "facebook"], ["대문자", "Google"], ["빈 글자", ""]])("%s 는 없는 것으로 읽는다", (_label, stored) => {
    sessionStorage.setItem(PROVIDER_KEY, stored);
    expect(readSocialLoginProvider()).toBeNull();
  });

  it("남긴 적이 없으면 null", () => {
    expect(readSocialLoginProvider()).toBeNull();
  });
});

describe("복구 뒤 다시 태우기는 한 번만", () => {
  it("표시 전에는 false, 표시하면 true", () => {
    expect(hasSocialLoginReactivated()).toBe(false);
    markSocialLoginReactivated();
    expect(sessionStorage.getItem(REACTIVATED_KEY)).toBe("1");
    expect(hasSocialLoginReactivated()).toBe(true);
  });

  it('"1" 이 아닌 값은 표시로 보지 않는다', () => {
    sessionStorage.setItem(REACTIVATED_KEY, "true");
    expect(hasSocialLoginReactivated()).toBe(false);
  });

  it("제공자를 지울 때 표시도 같이 지우고, 돌아올 곳은 건드리지 않는다", () => {
    persistSocialLoginProvider("kakao");
    markSocialLoginReactivated();
    persistSocialLoginRedirect("/history");

    clearSocialLoginProvider();

    expect(readSocialLoginProvider()).toBeNull();
    expect(hasSocialLoginReactivated()).toBe(false);
    expect(sessionStorage.getItem(REDIRECT_KEY)).toBe("/history");
  });
});
