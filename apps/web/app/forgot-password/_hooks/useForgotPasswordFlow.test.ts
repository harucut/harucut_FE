/**
 * 재설정 토큰이 만료되거나 이미 쓰였으면(401 AUTH-011) 코드 단계로 되돌린다.
 *
 * 공통 문구표의 AUTH-011 은 「다시 로그인」이다. 비밀번호를 잊은 사람에게는 틀린 안내라 이 흐름만
 * 따로 말한다. 분기가 빠지거나 코드 문자열이 어긋나면 공통 문구로 떨어지는데, 화면만 봐서는
 * 서버가 그렇게 답한 것과 구분되지 않아 여기서 못 박는다.
 */
import { act, renderHook } from "@testing-library/react";
import { useForgotPasswordFlow } from "@/app/forgot-password/_hooks/useForgotPasswordFlow";
import { ApiRequestError } from "@/lib/clientApi";

const mockRequestCode = jest.fn();
const mockVerifyCode = jest.fn();
const mockResetPassword = jest.fn();

jest.mock("@/lib/auth/passwordResetApi", () => ({
  requestPasswordResetCode: (...args: unknown[]) => mockRequestCode(...args),
  verifyPasswordResetCode: (...args: unknown[]) => mockVerifyCode(...args),
  resetPassword: (...args: unknown[]) => mockResetPassword(...args),
}));

const EMAIL = "reset@example.com";
const NEW_PASSWORD = "harucut1234!";

beforeEach(() => {
  jest.clearAllMocks();
  mockRequestCode.mockResolvedValue(undefined);
  mockVerifyCode.mockResolvedValue("reset-token");
  // 훅이 실패를 console 에도 남긴다. 테스트 출력의 잡음이라 막는다.
  jest.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

/** 코드를 받아 확인하고 새 비밀번호까지 친 상태 — 제출만 남았다. */
async function reachResetStep() {
  const { result } = renderHook(() => useForgotPasswordFlow());

  act(() => result.current.setEmail(EMAIL));
  await act(async () => {
    await result.current.sendCode();
  });
  act(() => result.current.setCode("VJG4K4"));
  await act(async () => {
    await result.current.verifyCode();
  });
  act(() => {
    result.current.setNewPassword(NEW_PASSWORD);
    result.current.setConfirmPassword(NEW_PASSWORD);
  });

  expect(result.current.step).toBe("RESET_PASSWORD");
  return result;
}

it("AUTH-011 이면 이메일은 두고 코드 단계로 되돌려 새 코드를 받게 한다", async () => {
  mockResetPassword.mockRejectedValue(
    new ApiRequestError({ status: 401, code: "AUTH-011" }),
  );
  const result = await reachResetStep();

  let ok: boolean | undefined;
  await act(async () => {
    ok = await result.current.submitNewPassword();
  });

  expect(ok).toBe(false);
  expect(mockResetPassword).toHaveBeenCalledWith("reset-token", NEW_PASSWORD);
  expect(result.current.step).toBe("VERIFY_CODE");
  expect(result.current.errors).toEqual({
    code: "인증 시간이 지났어요. 인증 코드를 다시 받아 주세요.",
  });
  // 지난 코드와 시계를 비워야 화면이 「인증 확인」 대신 「코드 보내기」를 내민다.
  expect(result.current.code).toBe("");
  expect(result.current.codeExpiresAt).toBeNull();
  expect(result.current.email).toBe(EMAIL);
});

it("AUTH-011 이 아닌 실패는 단계를 두고 공통 자리에 알린다", async () => {
  mockResetPassword.mockRejectedValue(new Error("network down"));
  const result = await reachResetStep();

  await act(async () => {
    await result.current.submitNewPassword();
  });

  expect(result.current.step).toBe("RESET_PASSWORD");
  expect(result.current.errors).toEqual({
    common: "비밀번호 변경에 실패했어요. 잠시 후 다시 시도해 주세요.",
  });
});

/*
  아래는 코드 단계와 새 비밀번호 단계의 나머지 갈래다. 서버로 보내기 전에 막는 것과,
  서버가 거절했을 때 어느 자리에 무엇을 말하는지를 본다.
*/
type Flow = { current: ReturnType<typeof useForgotPasswordFlow> };

function start() {
  return renderHook(() => useForgotPasswordFlow()).result as Flow;
}

async function run(action: () => Promise<boolean>) {
  let ok: boolean | undefined;
  await act(async () => {
    ok = await action();
  });
  return ok;
}

describe("코드 받기", () => {
  it("처음에는 코드 단계이고 이메일 칸은 열려 있다", () => {
    const result = start();

    expect(result.current.step).toBe("VERIFY_CODE");
    expect(result.current.description).toBe("가입한 이메일로 받은 인증 코드를 입력해 주세요.");
    expect(result.current.emailLocked).toBe(false);
    expect(result.current.codeExpiresAt).toBeNull();
    expect(result.current.errors).toEqual({});
  });

  it("앞뒤 공백을 뗀 이메일로 보내고, 보낸 뒤에는 이메일 칸을 잠그고 시계를 건다", async () => {
    const result = start();
    act(() => result.current.setEmail(`  ${EMAIL} `));

    expect(await run(result.current.sendCode)).toBe(true);

    expect(mockRequestCode).toHaveBeenCalledWith(EMAIL);
    expect(result.current.emailLocked).toBe(true);
    expect(result.current.codeExpiresAt).toEqual(expect.any(Number));
    expect(result.current.isSubmitting).toBe(false);
  });

  it.each([
    ["빈 값", "", "이메일을 입력해 주세요."],
    ["형식이 아닌 값", "not-an-email", "이메일 형식이 올바르지 않습니다."],
  ])("%s 은 서버로 보내지 않고 이메일 칸에 말한다", async (_label, email, message) => {
    const result = start();
    act(() => result.current.setEmail(email));

    expect(await run(result.current.sendCode)).toBe(false);

    expect(mockRequestCode).not.toHaveBeenCalled();
    expect(result.current.errors).toEqual({ email: message });
    expect(result.current.emailLocked).toBe(false);
    expect(result.current.isSubmitting).toBe(false);
  });

  it.each([
    ["가입되지 않은 계정", new ApiRequestError({ status: 404, code: "AUTH-020" }), "가입되지 않은 계정이에요."],
    ["소셜 전용 계정", new ApiRequestError({ status: 400, code: "AUTH-008" }), "소셜 계정은 비밀번호가 없어요. 가입할 때 쓴 소셜 로그인으로 들어와 주세요."],
    ["재요청 쿨다운", new ApiRequestError({ status: 429, code: "AUTH-040" }), "인증 코드를 너무 여러 번 시도했어요. 잠시 후 코드를 다시 받아 주세요."],
    ["모르는 실패", new Error("network down"), "인증 코드를 보내지 못했어요. 잠시 후 다시 시도해 주세요."],
  ])("%s 은 공통 자리에 그 사유를 말하고 이메일 칸을 잠그지 않는다", async (_label, error, message) => {
    mockRequestCode.mockRejectedValue(error);
    const result = start();
    act(() => result.current.setEmail(EMAIL));

    expect(await run(result.current.sendCode)).toBe(false);

    expect(result.current.errors).toEqual({ common: message });
    expect(result.current.emailLocked).toBe(false);
    expect(result.current.codeExpiresAt).toBeNull();
    expect(result.current.isSubmitting).toBe(false);
  });
});

describe("코드 확인", () => {
  async function sent() {
    const result = start();
    act(() => result.current.setEmail(EMAIL));
    await run(result.current.sendCode);
    return result;
  }

  it("맞으면 새 비밀번호 단계로 넘어가고 5분 시계를 내린다", async () => {
    const result = await sent();
    act(() => result.current.setCode(" VJG4K4 "));

    expect(await run(result.current.verifyCode)).toBe(true);

    expect(mockVerifyCode).toHaveBeenCalledWith(EMAIL, "VJG4K4");
    expect(result.current.step).toBe("RESET_PASSWORD");
    expect(result.current.description).toBe("새 비밀번호를 설정해 주세요.");
    expect(result.current.codeExpiresAt).toBeNull();
  });

  it("코드를 받기 전에 확인하면 서버로 보내지 않고 코드 칸에 말한다", async () => {
    const result = start();
    act(() => {
      result.current.setEmail(EMAIL);
      result.current.setCode("VJG4K4");
    });

    expect(await run(result.current.verifyCode)).toBe(false);

    expect(mockVerifyCode).not.toHaveBeenCalled();
    expect(result.current.errors).toEqual({ code: "먼저 인증 코드를 받아 주세요." });
  });

  it("빈 코드는 서버로 보내지 않는다", async () => {
    const result = await sent();

    expect(await run(result.current.verifyCode)).toBe(false);

    expect(mockVerifyCode).not.toHaveBeenCalled();
    expect(result.current.errors).toEqual({ code: "인증 코드를 입력해 주세요." });
    expect(result.current.isSubmitting).toBe(false);
  });

  it("5분이 지난 코드는 서버로 보내지 않는다", async () => {
    jest.useFakeTimers();
    try {
      const result = await sent();
      act(() => result.current.setCode("VJG4K4"));
      jest.setSystemTime(Date.now() + 5 * 60 * 1000);

      expect(await run(result.current.verifyCode)).toBe(false);

      expect(mockVerifyCode).not.toHaveBeenCalled();
      expect(result.current.errors).toEqual({ code: "인증 시간이 만료되었어요. 코드를 다시 보내 주세요." });
    } finally {
      jest.useRealTimers();
    }
  });

  it.each([
    ["틀린 코드", new ApiRequestError({ status: 400, code: "AUTH-003" }), "인증 코드가 올바르지 않거나 만료됐어요."],
    ["모르는 실패", new Error("network down"), "인증에 실패했어요. 이메일과 코드를 다시 확인해 주세요."],
  ])("%s 는 공통 자리에 말하고 코드 단계에 남는다", async (_label, error, message) => {
    mockVerifyCode.mockRejectedValue(error);
    const result = await sent();
    act(() => result.current.setCode("VJG4K4"));

    expect(await run(result.current.verifyCode)).toBe(false);

    expect(result.current.step).toBe("VERIFY_CODE");
    expect(result.current.errors).toEqual({ common: message });
    // 시계와 친 코드는 그대로다 — 고쳐서 다시 넣을 수 있다.
    expect(result.current.codeExpiresAt).toEqual(expect.any(Number));
    expect(result.current.code).toBe("VJG4K4");
  });
});

describe("새 비밀번호", () => {
  it("인증 없이 제출하면 서버로 보내지 않고 처음부터 하라고 말한다", async () => {
    const result = start();
    act(() => {
      result.current.setNewPassword(NEW_PASSWORD);
      result.current.setConfirmPassword(NEW_PASSWORD);
    });

    expect(await run(result.current.submitNewPassword)).toBe(false);

    expect(mockResetPassword).not.toHaveBeenCalled();
    expect(result.current.errors).toEqual({ common: "인증 정보가 없어요. 처음부터 다시 진행해 주세요." });
  });

  it.each([
    ["빈 비밀번호", "", "", { newPassword: "비밀번호를 입력해 주세요." }],
    ["8자 미만", "abc1234", "abc1234", { newPassword: "비밀번호는 최소 8자 이상이어야 합니다." }],
    ["확인을 비움", NEW_PASSWORD, "", { confirmPassword: "새 비밀번호 확인을 입력해 주세요." }],
    ["확인이 다름", NEW_PASSWORD, `${NEW_PASSWORD}x`, { confirmPassword: "비밀번호가 서로 일치하지 않아요." }],
  ])("%s 이면 서버로 보내지 않고 그 칸에 말한다", async (_label, password, confirm, errors) => {
    const result = await reachResetStep();
    act(() => {
      result.current.setNewPassword(password);
      result.current.setConfirmPassword(confirm);
    });

    expect(await run(result.current.submitNewPassword)).toBe(false);

    expect(mockResetPassword).not.toHaveBeenCalled();
    expect(result.current.errors).toEqual(errors);
    expect(result.current.step).toBe("RESET_PASSWORD");
    expect(result.current.isSubmitting).toBe(false);
  });

  it("바꾸면 받은 토큰과 새 비밀번호를 보내고 성공을 돌려준다", async () => {
    mockResetPassword.mockResolvedValue(undefined);
    const result = await reachResetStep();

    expect(await run(result.current.submitNewPassword)).toBe(true);

    expect(mockResetPassword).toHaveBeenCalledWith("reset-token", NEW_PASSWORD);
    expect(result.current.errors).toEqual({});
    expect(result.current.isSubmitting).toBe(false);
  });

  it("서버가 코드로 거절하면 그 코드의 문장을 공통 자리에 쓴다", async () => {
    mockResetPassword.mockRejectedValue(new ApiRequestError({ status: 500, code: "GEN-091" }));
    const result = await reachResetStep();

    expect(await run(result.current.submitNewPassword)).toBe(false);

    expect(result.current.errors).toEqual({ common: "서버에 문제가 생겼어요. 잠시 후 다시 시도해 주세요." });
    expect(result.current.step).toBe("RESET_PASSWORD");
  });
});

describe("처음부터 다시", () => {
  it("이메일·코드·토큰·비밀번호를 모두 비우고 코드 단계로 돌아간다", async () => {
    const result = await reachResetStep();

    act(() => result.current.restart());

    expect(result.current).toMatchObject({
      step: "VERIFY_CODE",
      errors: {},
      isSubmitting: false,
      email: "",
      code: "",
      emailLocked: false,
      codeExpiresAt: null,
      newPassword: "",
      confirmPassword: "",
    });
    // 토큰도 버렸다 — 비밀번호만 다시 채워 제출해도 나가지 않는다.
    act(() => {
      result.current.setNewPassword(NEW_PASSWORD);
      result.current.setConfirmPassword(NEW_PASSWORD);
    });
    expect(await run(result.current.submitNewPassword)).toBe(false);
    expect(mockResetPassword).not.toHaveBeenCalled();
  });
});
