/**
 * @jest-environment node
 *
 * 공개 화면(/pricing·/terms·/privacy)이 회원 껍데기를 줄지 가르는 판정. 둘 중 하나만 있어도 회원으로 본다 —
 * accessToken 이 만료돼 지워지고 refreshToken 만 남은 사람도 로그인한 사람이다.
 */
import { hasSessionCookie } from "@/lib/server/hasSessionCookie";

let mockJar: Record<string, string> = {};
jest.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (name in mockJar ? { name, value: mockJar[name] } : undefined),
  }),
}));

it.each([
  ["accessToken 만 있다", { accessToken: "a" }],
  ["refreshToken 만 있다", { refreshToken: "r" }],
  ["둘 다 있다", { accessToken: "a", refreshToken: "r" }],
  ["accessToken 은 비었고 refreshToken 이 있다", { accessToken: "", refreshToken: "r" }],
])("%s → 회원", async (_name, jar) => {
  mockJar = jar;

  await expect(hasSessionCookie()).resolves.toBe(true);
});

it.each([
  ["쿠키가 없다", {}],
  ["다른 쿠키만 있다", { guestTrial: "1" }],
  ["이름만 있고 값이 비었다", { accessToken: "", refreshToken: "" }],
])("%s → 비회원", async (_name, jar) => {
  mockJar = jar;

  await expect(hasSessionCookie()).resolves.toBe(false);
});
