/**
 * jsdom 은 다른 문서로 가는 이동을 구현하지 않는다(해시만 바꾸는 이동은 한다).
 * 그래서 백엔드 주소를 「지금 문서 + #」으로 두면 `location.href = …` 가 실제로 반영되고,
 * 인가 주소를 어떻게 이어 붙이는지(`<백엔드>/oauth2/authorization/<제공자>`)를 값으로 볼 수 있다.
 */
const BACKEND = "http://localhost/#backend";

// import 가 없는 파일은 전역 스크립트로 읽혀 다른 시험의 같은 이름과 부딪힌다.
export {};

async function load() {
  process.env.NEXT_PUBLIC_BASE_URL = BACKEND;
  jest.resetModules();
  return import("@/lib/authLogin");
}

const originalBase = process.env.NEXT_PUBLIC_BASE_URL;

beforeEach(() => {
  sessionStorage.clear();
  window.location.hash = "";
});

afterAll(() => {
  if (originalBase === undefined) delete process.env.NEXT_PUBLIC_BASE_URL;
  else process.env.NEXT_PUBLIC_BASE_URL = originalBase;
});

it.each(["google", "kakao", "naver", "apple"] as const)("%s 인가 주소로 넘기고 돌아올 곳·제공자를 남긴다", async (provider) => {
  const { startSocialLogin } = await load();

  startSocialLogin(provider, "/mypage");

  expect(window.location.href).toBe(`http://localhost/#backend/oauth2/authorization/${provider}`);
  expect(sessionStorage.getItem("social-login-redirect")).toBe("/mypage");
  expect(sessionStorage.getItem("social-login-provider")).toBe(provider);
});

it("돌아올 곳이 안전하지 않으면 앞서 남긴 값까지 지우고 넘긴다", async () => {
  const { startSocialLogin } = await load();
  sessionStorage.setItem("social-login-redirect", "/history");

  startSocialLogin("kakao", "https://evil.example");

  expect(sessionStorage.getItem("social-login-redirect")).toBeNull();
  expect(sessionStorage.getItem("social-login-provider")).toBe("kakao");
  expect(window.location.href).toBe("http://localhost/#backend/oauth2/authorization/kakao");
});

it("돌아올 곳 없이 불러도 제공자는 남긴다", async () => {
  const { startSocialLogin } = await load();

  startSocialLogin("naver");

  expect(sessionStorage.getItem("social-login-redirect")).toBeNull();
  expect(sessionStorage.getItem("social-login-provider")).toBe("naver");
});
