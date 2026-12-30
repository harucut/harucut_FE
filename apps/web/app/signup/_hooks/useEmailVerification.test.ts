/**
 * 가입 화면의 이메일 인증 — 코드 보내기, 확인, 그리고 인증이 풀리는 세 가지 길.
 *
 * 시계가 둘이다. 코드 5분(useEmailCodeChallenge)과, 인증을 마친 뒤 서버가 그 사실을 기억하는 10분.
 * 화면은 서버보다 15초 일찍 끊는다. 가입 화면 시험은 이 훅을 통째로 흉내 내므로 여기서 실제로 돌린다.
 */
import { act, renderHook } from "@testing-library/react";
import { useEmailVerification, VERIFICATION_EXPIRED_MESSAGE } from "@/app/signup/_hooks/useEmailVerification";
import { ApiRequestError } from "@/lib/clientApi";

const mockSend = jest.fn();
const mockVerify = jest.fn();

jest.mock("@/lib/auth/authApi", () => ({
  sendEmailAuthCode: (...args: unknown[]) => mockSend(...args),
  verifyEmailAuthCode: (...args: unknown[]) => mockVerify(...args),
}));

const EMAIL = "new@example.com";
const CODE = "VJG4K4";
const START = new Date("2026-12-25T09:00:00+09:00").getTime();
const MINUTE = 60 * 1000;

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(START);
  jest.clearAllMocks();
  mockSend.mockResolvedValue(undefined);
  mockVerify.mockResolvedValue(undefined);
  // 훅이 실패를 console 에도 남긴다. 테스트 출력의 잡음이라 막는다.
  jest.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

function setup() {
  return renderHook(() => useEmailVerification()).result;
}

type Hook = ReturnType<typeof setup>;

async function send(result: Hook, email = EMAIL) {
  let ok: boolean | undefined;
  await act(async () => {
    ok = await result.current.sendCode(email);
  });
  return ok;
}

async function verify(result: Hook, email = EMAIL, code = CODE) {
  let ok: boolean | undefined;
  await act(async () => {
    ok = await result.current.verifyCode(email, code);
  });
  return ok;
}

it("처음에는 아무것도 보내지도 인증하지도 않은 상태다", () => {
  const result = setup();

  expect(result.current).toMatchObject({
    verifiedEmail: null,
    verifiedExpiresAt: null,
    isEmailVerified: false,
    emailCode: "",
    isSendingCode: false,
    isVerifyingCode: false,
    emailError: null,
    codeError: null,
    codeExpiresAt: null,
  });
});

describe("코드 보내기", () => {
  it("앞뒤 공백을 뗀 이메일로 보내고 5분 시계를 건다", async () => {
    const result = setup();

    expect(await send(result, `  ${EMAIL}  `)).toBe(true);

    expect(mockSend).toHaveBeenCalledWith(EMAIL);
    expect(result.current.codeExpiresAt).toBe(START + 5 * MINUTE);
    expect(result.current.emailError).toBeNull();
    expect(result.current.isSendingCode).toBe(false);
  });

  it.each([
    ["빈 값", "   ", "이메일을 입력해 주세요."],
    ["형식이 아닌 값", "not-an-email", "이메일 형식이 올바르지 않습니다."],
  ])("%s 은 서버로 보내지 않고 이메일 칸에 말한다", async (_label, email, message) => {
    const result = setup();

    expect(await send(result, email)).toBe(false);

    expect(mockSend).not.toHaveBeenCalled();
    expect(result.current.emailError).toBe(message);
    expect(result.current.codeExpiresAt).toBeNull();
  });

  it("보내는 동안에는 보내는 중이다", async () => {
    let finish!: () => void;
    mockSend.mockReturnValue(new Promise<void>((resolve) => { finish = resolve; }));
    const result = setup();

    let pending!: Promise<boolean>;
    act(() => {
      pending = result.current.sendCode(EMAIL);
    });
    expect(result.current.isSendingCode).toBe(true);

    await act(async () => {
      finish();
      await pending;
    });
    expect(result.current.isSendingCode).toBe(false);
  });

  // 실패 사유를 한 문장으로 뭉개면 쿨다운에 걸린 사람은 될 때까지 계속 누른다.
  it.each([
    ["이미 가입한 이메일", new ApiRequestError({ status: 409, code: "AUTH-030" }), "이미 사용 중인 이메일이에요."],
    ["재요청 쿨다운", new ApiRequestError({ status: 429, code: "AUTH-040" }), "인증 코드를 너무 여러 번 시도했어요. 잠시 후 코드를 다시 받아 주세요."],
    ["메일 발송 실패", new ApiRequestError({ status: 500, code: "AUTH-090" }), "인증 메일을 보내지 못했어요. 잠시 후 다시 시도해 주세요."],
    ["모르는 실패", new Error("network down"), "인증 코드를 보내지 못했어요. 잠시 후 다시 시도해 주세요."],
  ])("%s 은 이메일 칸에 그 사유를 말하고 시계를 걸지 않는다", async (_label, error, message) => {
    mockSend.mockRejectedValue(error);
    const result = setup();

    expect(await send(result)).toBe(false);

    expect(result.current.emailError).toBe(message);
    expect(result.current.codeExpiresAt).toBeNull();
    expect(result.current.isSendingCode).toBe(false);
  });

  it("다시 보내면 코드 칸을 비우고 시계를 새로 걸며, 지난 오류를 지운다", async () => {
    const result = setup();
    await send(result);
    act(() => result.current.setEmailCode("OLD111"));
    mockVerify.mockRejectedValueOnce(new ApiRequestError({ status: 400, code: "AUTH-003" }));
    await verify(result, EMAIL, "OLD111");
    expect(result.current.codeError).not.toBeNull();

    jest.setSystemTime(START + 2 * MINUTE);
    await send(result);

    expect(result.current.emailCode).toBe("");
    expect(result.current.codeError).toBeNull();
    expect(result.current.codeExpiresAt).toBe(START + 7 * MINUTE);
  });
});

describe("코드 확인", () => {
  it("맞으면 인증된 이메일을 기억하고, 서버의 10분보다 15초 일찍 끝나는 시계를 건다", async () => {
    const result = setup();
    await send(result);

    expect(await verify(result, ` ${EMAIL} `, ` ${CODE} `)).toBe(true);

    expect(mockVerify).toHaveBeenCalledWith(EMAIL, CODE);
    expect(result.current.isEmailVerified).toBe(true);
    expect(result.current.verifiedEmail).toBe(EMAIL);
    expect(result.current.verifiedExpiresAt).toBe(START + 10 * MINUTE - 15 * 1000);
    expect(result.current.codeError).toBeNull();
    expect(result.current.isVerifyingCode).toBe(false);
  });

  it("코드를 보낸 적이 없으면 서버로 보내지 않고 코드 칸에 말한다", async () => {
    const result = setup();

    expect(await verify(result)).toBe(false);

    expect(mockVerify).not.toHaveBeenCalled();
    expect(result.current.codeError).toBe("먼저 인증 코드를 보내 주세요.");
    expect(result.current.emailError).toBeNull();
  });

  it("이메일이 형식에 안 맞으면 이메일 칸에 말한다", async () => {
    const result = setup();
    await send(result);

    expect(await verify(result, "broken", CODE)).toBe(false);

    expect(mockVerify).not.toHaveBeenCalled();
    expect(result.current.emailError).toBe("이메일 형식이 올바르지 않습니다.");
    expect(result.current.codeError).toBeNull();
  });

  // 보낸 뒤 이메일을 고쳤는데 화면이 그 사실을 훅에 알리지 못한 경우(handleEmailChange 를 안 거친 값)까지 막는다.
  it("코드를 받은 이메일과 다르면 서버로 보내지 않는다", async () => {
    const result = setup();
    await send(result);

    expect(await verify(result, "other@example.com", CODE)).toBe(false);

    expect(mockVerify).not.toHaveBeenCalled();
    expect(result.current.codeError).toBe("이메일이 변경되었어요. 인증 코드를 다시 보내 주세요.");
  });

  it("5분이 지난 코드는 서버로 보내지 않는다 — 딱 5분째부터 만료다", async () => {
    const result = setup();
    await send(result);

    jest.setSystemTime(START + 5 * MINUTE - 1);
    expect(await verify(result)).toBe(true);

    const late = setup();
    jest.setSystemTime(START);
    await send(late);
    mockVerify.mockClear();
    jest.setSystemTime(START + 5 * MINUTE);

    expect(await verify(late)).toBe(false);
    expect(mockVerify).not.toHaveBeenCalled();
    expect(late.current.codeError).toBe("인증 시간이 만료되었어요. 코드를 다시 보내 주세요.");
  });

  it("빈 코드는 서버로 보내지 않는다", async () => {
    const result = setup();
    await send(result);

    expect(await verify(result, EMAIL, "   ")).toBe(false);

    expect(mockVerify).not.toHaveBeenCalled();
    expect(result.current.codeError).toBe("인증 코드를 입력해 주세요.");
  });

  it.each([
    ["틀린 코드", new ApiRequestError({ status: 400, code: "AUTH-003" }), "인증 코드가 올바르지 않거나 만료됐어요."],
    ["시도 초과", new ApiRequestError({ status: 429, code: "AUTH-040" }), "인증 코드를 너무 여러 번 시도했어요. 잠시 후 코드를 다시 받아 주세요."],
    ["모르는 실패", new Error("network down"), "인증 코드가 올바르지 않아요."],
  ])("%s 는 코드 칸에 말하고 인증되지 않은 채로 둔다", async (_label, error, message) => {
    mockVerify.mockRejectedValue(error);
    const result = setup();
    await send(result);

    expect(await verify(result)).toBe(false);

    expect(result.current.codeError).toBe(message);
    expect(result.current.isEmailVerified).toBe(false);
    expect(result.current.verifiedExpiresAt).toBeNull();
    expect(result.current.isVerifyingCode).toBe(false);
    // 5분 시계는 그대로다 — 같은 코드를 고쳐 다시 넣을 수 있다.
    expect(result.current.codeExpiresAt).toBe(START + 5 * MINUTE);
  });
});

describe("인증이 풀리는 길", () => {
  async function verified() {
    const result = setup();
    await send(result);
    act(() => result.current.setEmailCode(CODE));
    await verify(result);
    expect(result.current.isEmailVerified).toBe(true);
    return result;
  }

  it("유효시간(9분 45초)이 지나면 스스로 풀고 이메일 칸에 다시 받으라고 말한다", async () => {
    const result = await verified();

    act(() => { jest.advanceTimersByTime(10 * MINUTE - 15 * 1000 - 1); });
    expect(result.current.isEmailVerified).toBe(true);
    expect(result.current.emailError).toBeNull();

    act(() => { jest.advanceTimersByTime(1); });
    expect(result.current.isEmailVerified).toBe(false);
    expect(result.current.verifiedEmail).toBeNull();
    expect(result.current.verifiedExpiresAt).toBeNull();
    expect(result.current.emailError).toBe(VERIFICATION_EXPIRED_MESSAGE);
    expect(VERIFICATION_EXPIRED_MESSAGE).toBe("인증 유효시간이 지났어요. 인증을 다시 받아 주세요.");
  });

  it("이메일을 고치면 인증과 보낸 코드를 함께 버린다", async () => {
    const result = await verified();

    act(() => result.current.handleEmailChange("other@example.com"));

    expect(result.current.isEmailVerified).toBe(false);
    expect(result.current.verifiedExpiresAt).toBeNull();
    expect(result.current.codeExpiresAt).toBeNull();
    expect(result.current.emailCode).toBe("");
    // 풀린 뒤에는 유효시간 시계도 돌지 않는다 — 한참 뒤에 「유효시간이 지났어요」가 튀어나오지 않는다.
    act(() => { jest.advanceTimersByTime(20 * MINUTE); });
    expect(result.current.emailError).toBeNull();
  });

  it("앞뒤 공백만 달라진 것은 같은 이메일이다 — 인증을 풀지 않고 오류만 지운다", async () => {
    const result = await verified();

    act(() => result.current.handleEmailChange(`  ${EMAIL} `));

    expect(result.current.isEmailVerified).toBe(true);
    expect(result.current.verifiedEmail).toBe(EMAIL);
    expect(result.current.codeExpiresAt).toBe(START + 5 * MINUTE);
  });

  it("이메일을 고치면 두 칸의 지난 오류를 지운다", async () => {
    const result = setup();
    await send(result, "broken");
    expect(result.current.emailError).not.toBeNull();

    act(() => result.current.handleEmailChange("broke"));

    expect(result.current.emailError).toBeNull();
    expect(result.current.codeError).toBeNull();
  });

  it("reset 은 전부 처음으로 되돌린다", async () => {
    const result = await verified();

    act(() => result.current.reset());

    expect(result.current).toMatchObject({
      verifiedEmail: null,
      verifiedExpiresAt: null,
      isEmailVerified: false,
      emailCode: "",
      isSendingCode: false,
      isVerifyingCode: false,
      emailError: null,
      codeError: null,
      codeExpiresAt: null,
    });
    act(() => { jest.advanceTimersByTime(20 * MINUTE); });
    expect(result.current.emailError).toBeNull();
  });
});
