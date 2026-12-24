/** @jest-environment node */

/**
 * 로그인·가입·비밀번호 재설정 API 어댑터가 보내는 요청과 돌려주는 값(tests/requestCases.ts).
 *
 * 화면 테스트는 이 모듈들을 목으로 바꾼다. 여기서는 `fetch` 만 바꾸고 `clientApi` 는 진짜를 돌린다 —
 * 그래야 「로그인 401 은 재발급을 부르지 않는다」처럼 두 모듈이 맞물리는 자리를 본다.
 */
import * as auth from "@/lib/auth/authApi";
import * as passwordReset from "@/lib/auth/passwordResetApi";
import { describeRequestCases, installFetchRecorder, type RequestCase } from "@/tests/requestCases";

const cases: RequestCase[] = [
  {
    name: "loginWithEmail",
    call: () => auth.loginWithEmail("a@example.com", "pw 1!"),
    method: "POST",
    path: "/api/client/auth/login",
    // remember 같은 계약에 없는 키를 싣지 않는다.
    body: { email: "a@example.com", password: "pw 1!" },
    data: { userStatus: "ACTIVE" },
    empty: "throws",
  },
  {
    name: "sendEmailAuthCode",
    call: () => auth.sendEmailAuthCode("a@example.com"),
    method: "POST",
    path: "/api/client/auth/email/code",
    body: { email: "a@example.com" },
    returns: undefined,
    empty: { value: undefined },
  },
  {
    name: "verifyEmailAuthCode",
    call: () => auth.verifyEmailAuthCode("a@example.com", "123456"),
    method: "POST",
    path: "/api/client/auth/email/verification",
    body: { email: "a@example.com", code: "123456" },
    returns: undefined,
    empty: { value: undefined },
  },
  {
    name: "signupWithEmail",
    call: () => auth.signupWithEmail({ email: "a@example.com", password: "pw 1!", username: "하루" }),
    method: "POST",
    path: "/api/client/auth/register",
    body: { email: "a@example.com", password: "pw 1!", username: "하루" },
    data: { userId: 1 },
    // 봉투를 풀지 않고 통째로 돌려준다.
    returns: { code: "GEN-000", status: 200, data: { userId: 1 } },
    empty: { value: { code: "GEN-000", status: 200 } },
  },
  {
    name: "exchangeAppLoginCode",
    call: () => auth.exchangeAppLoginCode("one-time", "verifier"),
    method: "POST",
    path: "/api/client/auth/oauth2/exchange",
    body: { code: "one-time", codeVerifier: "verifier" },
    returns: undefined,
    empty: { value: undefined },
  },
  {
    name: "reactivateAccount",
    call: () => auth.reactivateAccount(),
    method: "POST",
    path: "/api/client/reactivate",
    returns: undefined,
    empty: { value: undefined },
  },
  {
    name: "requestPasswordResetCode",
    call: () => passwordReset.requestPasswordResetCode("a@example.com"),
    method: "POST",
    path: "/api/client/auth/password/reset/code",
    body: { email: "a@example.com" },
    returns: undefined,
    empty: { value: undefined },
  },
  {
    name: "resetPassword",
    call: () => passwordReset.resetPassword("reset-token", "new pw 1!"),
    method: "PATCH",
    path: "/api/client/auth/password/reset",
    body: { resetToken: "reset-token", newPassword: "new pw 1!" },
    returns: undefined,
    empty: { value: undefined },
  },
];

describeRequestCases("인증 API 어댑터", cases, { credentials: "include" });

describe("verifyPasswordResetCode", () => {
  let recorder: ReturnType<typeof installFetchRecorder>;
  beforeEach(() => {
    recorder = installFetchRecorder();
  });
  afterEach(() => recorder.restore());

  it("코드를 보내고 resetToken 을 꺼낸다", async () => {
    recorder.respondData({ resetToken: "reset-token" });

    await expect(passwordReset.verifyPasswordResetCode("a@example.com", "123456")).resolves.toBe("reset-token");

    expect(recorder.sent).toHaveLength(1);
    expect(recorder.sent[0]).toMatchObject({
      method: "POST",
      path: "/api/client/auth/password/reset/verification",
      body: { email: "a@example.com", code: "123456" },
      credentials: "include",
    });
  });

  it.each([
    ["data 가 없음", undefined],
    ["resetToken 이 없음", {}],
    ["resetToken 이 빈 글자", { resetToken: "" }],
  ])("200 인데 %s 이면 끊는다 — 빈 토큰으로 다음 단계에 보내지 않는다", async (_name, data) => {
    recorder.respondData(data);

    await expect(passwordReset.verifyPasswordResetCode("a@example.com", "123456")).rejects.toThrow("resetToken missing");
  });

  it("서버가 거절하면 코드를 그대로 올린다", async () => {
    recorder.respondError(400, "AUTH-021", "코드 불일치");

    await expect(passwordReset.verifyPasswordResetCode("a@example.com", "000000")).rejects.toMatchObject({
      name: "ApiRequestError",
      status: 400,
      code: "AUTH-021",
    });
  });
});

/**
 * 비인증 경로의 401 은 「토큰 만료」가 아니라 「틀렸다」다. 재발급을 부르면 비밀번호를 틀린 사람이
 * 세션 만료 처리(전역 로그인 유도)를 받고, 재발급이 실패한 오류로 원래 코드가 가려진다.
 * 면제 목록은 lib/clientApi.ts 의 SESSION_REFRESH_EXEMPT_PATHS — 이 어댑터의 경로와 글자가 맞아야 돈다.
 */
describe("비인증 경로의 401 은 재발급 없이 그대로 올라온다", () => {
  let recorder: ReturnType<typeof installFetchRecorder>;
  beforeEach(() => {
    recorder = installFetchRecorder();
  });
  afterEach(() => recorder.restore());

  it.each([
    ["loginWithEmail", "/api/client/auth/login", () => auth.loginWithEmail("a@example.com", "wrong")],
    ["sendEmailAuthCode", "/api/client/auth/email/code", () => auth.sendEmailAuthCode("a@example.com")],
    ["verifyEmailAuthCode", "/api/client/auth/email/verification", () => auth.verifyEmailAuthCode("a@example.com", "0")],
    ["signupWithEmail", "/api/client/auth/register", () => auth.signupWithEmail({ email: "a@example.com", password: "p", username: "u" })],
    ["requestPasswordResetCode", "/api/client/auth/password/reset/code", () => passwordReset.requestPasswordResetCode("a@example.com")],
    ["verifyPasswordResetCode", "/api/client/auth/password/reset/verification", () => passwordReset.verifyPasswordResetCode("a@example.com", "0")],
    ["resetPassword", "/api/client/auth/password/reset", () => passwordReset.resetPassword("t", "p")],
  ])("%s", async (_name, path, call) => {
    recorder.respondError(401, "AUTH-001", "인증 실패");

    await expect(call()).rejects.toMatchObject({ name: "ApiRequestError", status: 401, code: "AUTH-001" });

    expect(recorder.sent.map((request) => request.path)).toEqual([path]);
  });

  // 면제가 아닌 두 경로 — 지금 동작을 적어 둔다. 401 이면 재발급을 한 번 부른다.
  it.each([
    ["exchangeAppLoginCode", "/api/client/auth/oauth2/exchange", () => auth.exchangeAppLoginCode("c", "v")],
    ["reactivateAccount", "/api/client/reactivate", () => auth.reactivateAccount()],
  ])("%s 는 면제가 아니다 — 401 이면 재발급을 부르고, 재발급이 거절되면 처음 401 을 올린다", async (_name, path, call) => {
    recorder.respondError(401, "AUTH-012", "만료");
    recorder.respondError(401, "AUTH-014", "refresh 만료");

    await expect(call()).rejects.toMatchObject({ status: 401, code: "AUTH-012" });

    expect(recorder.sent.map((request) => request.path)).toEqual([path, "/api/client/reissue"]);
  });
});
