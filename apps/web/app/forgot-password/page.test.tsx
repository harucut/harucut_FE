/**
 * 비밀번호 찾기 화면 — 훅과 두 폼을 실제로 이어 붙여, 코드 받기부터 로그인으로 돌아가기까지 본다.
 * 갈래별 문구는 _hooks/useForgotPasswordFlow.test.ts 가 본다. 여기서는 화면이 그 상태를 어떻게 잇는지다.
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import ForgotPasswordPage from "@/app/forgot-password/page";
import { ApiRequestError } from "@/lib/clientApi";
import { sentenceText } from "@/tests/sentenceText";

const mockPush = jest.fn();
let mockSearchParams = new URLSearchParams();
const mockRequestCode = jest.fn();
const mockVerifyCode = jest.fn();
const mockResetPassword = jest.fn();

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
  useSearchParams: () => mockSearchParams,
}));

// 브랜드 패널은 캔버스(FramePreview)를 그린다. 폼과 아래 줄만 필요하다.
jest.mock("@/components/auth/AuthPageShell", () => ({
  AuthPageShell: jest.requireActual("@/tests/stubs").AuthPageShellStub,
}));

jest.mock("@/lib/auth/passwordResetApi", () => ({
  requestPasswordResetCode: (...args: unknown[]) => mockRequestCode(...args),
  verifyPasswordResetCode: (...args: unknown[]) => mockVerifyCode(...args),
  resetPassword: (...args: unknown[]) => mockResetPassword(...args),
}));

const EMAIL = "reset@example.com";
const NEW_PASSWORD = "harucut1234!";

beforeEach(() => {
  jest.clearAllMocks();
  mockSearchParams = new URLSearchParams();
  mockRequestCode.mockResolvedValue(undefined);
  mockVerifyCode.mockResolvedValue("reset-token");
  mockResetPassword.mockResolvedValue(undefined);
  jest.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

async function sendCode() {
  fireEvent.change(screen.getByLabelText("이메일"), { target: { value: EMAIL } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "코드 보내기" }));
  });
}

async function reachResetStep() {
  render(<ForgotPasswordPage />);
  await sendCode();
  fireEvent.change(screen.getByLabelText("인증 코드"), { target: { value: "vjg4k4" } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "인증 확인" }));
  });
  await screen.findByLabelText("새 비밀번호");
}

describe("코드 단계", () => {
  it("처음에는 되돌릴 것이 없다 — 「처음부터 다시」와 스팸함 안내가 없다", () => {
    render(<ForgotPasswordPage />);

    expect(screen.getByRole("button", { name: "코드 보내기" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "처음부터 다시" })).not.toBeInTheDocument();
    expect(screen.queryByText("메일이 오지 않으면 스팸함을 확인해 주세요.")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "로그인으로 돌아가기" })).toBeInTheDocument();
  });

  it("코드를 보내면 이메일 칸을 잠그고 시계·스팸함 안내·「처음부터 다시」를 내놓는다", async () => {
    render(<ForgotPasswordPage />);

    await sendCode();

    expect(mockRequestCode).toHaveBeenCalledWith(EMAIL);
    expect(screen.getByLabelText("이메일")).toHaveAttribute("readonly");
    expect(screen.getByText(sentenceText("인증 코드가 전송되었어요. 5분 안에 입력해 주세요."))).toBeInTheDocument();
    expect(screen.getByText("메일이 오지 않으면 스팸함을 확인해 주세요.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "처음부터 다시" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "인증 확인" })).toBeInTheDocument();
  });

  it("보내지 못하면 폼 안에 사유를 말하고 이메일 칸은 열어 둔다", async () => {
    mockRequestCode.mockRejectedValue(new ApiRequestError({ status: 404, code: "AUTH-020" }));
    render(<ForgotPasswordPage />);

    await sendCode();

    expect(screen.getByRole("alert")).toHaveTextContent("가입되지 않은 계정이에요.");
    expect(screen.getByLabelText("이메일")).not.toHaveAttribute("readonly");
    expect(screen.queryByText("메일이 오지 않으면 스팸함을 확인해 주세요.")).not.toBeInTheDocument();
  });

  it("코드를 친 뒤 Enter(폼 제출)로도 확인한다 — 대문자로 바꾼 값이 간다", async () => {
    const { container } = render(<ForgotPasswordPage />);
    await sendCode();
    fireEvent.change(screen.getByLabelText("인증 코드"), { target: { value: "vjg4k4" } });

    await act(async () => {
      fireEvent.submit(container.querySelector("form")!);
    });

    expect(mockVerifyCode).toHaveBeenCalledWith(EMAIL, "VJG4K4");
    expect(await screen.findByLabelText("새 비밀번호")).toBeInTheDocument();
  });

  it("「처음부터 다시」는 이메일을 비우고 잠금을 푼다", async () => {
    render(<ForgotPasswordPage />);
    await sendCode();

    fireEvent.click(screen.getByRole("button", { name: "처음부터 다시" }));

    expect(screen.getByLabelText("이메일")).toHaveValue("");
    expect(screen.getByLabelText("이메일")).not.toHaveAttribute("readonly");
    expect(screen.getByRole("button", { name: "코드 보내기" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "처음부터 다시" })).not.toBeInTheDocument();
  });
});

describe("새 비밀번호 단계", () => {
  it("인증을 마치면 새 비밀번호 폼으로 바뀌고 스팸함 안내는 걷는다", async () => {
    await reachResetStep();

    expect(screen.getByText(sentenceText("인증이 완료되었어요. 새 비밀번호를 입력해 주세요."))).toBeInTheDocument();
    expect(screen.queryByLabelText("인증 코드")).not.toBeInTheDocument();
    expect(screen.queryByText("메일이 오지 않으면 스팸함을 확인해 주세요.")).not.toBeInTheDocument();
  });

  it("바꾸면 로그인 화면이 말하도록 passwordChanged=1 을 들려 보낸다", async () => {
    await reachResetStep();
    fireEvent.change(screen.getByLabelText("새 비밀번호"), { target: { value: NEW_PASSWORD } });
    fireEvent.change(screen.getByLabelText("새 비밀번호 확인"), { target: { value: NEW_PASSWORD } });

    fireEvent.click(screen.getByRole("button", { name: "비밀번호 변경하기" }));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/login?passwordChanged=1"));
    expect(mockResetPassword).toHaveBeenCalledWith("reset-token", NEW_PASSWORD);
    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it("확인이 다르면 그 칸에 말하고 어디로도 보내지 않는다", async () => {
    await reachResetStep();
    fireEvent.change(screen.getByLabelText("새 비밀번호"), { target: { value: NEW_PASSWORD } });
    fireEvent.change(screen.getByLabelText("새 비밀번호 확인"), { target: { value: "different1234!" } });

    fireEvent.click(screen.getByRole("button", { name: "비밀번호 변경하기" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("비밀번호가 서로 일치하지 않아요.");
    expect(screen.getByLabelText("새 비밀번호 확인")).toHaveAttribute("aria-describedby", alert.id);
    expect(mockResetPassword).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("서버가 거절하면 폼 안에 말하고 이 단계에 남는다", async () => {
    mockResetPassword.mockRejectedValue(new Error("network down"));
    await reachResetStep();
    fireEvent.change(screen.getByLabelText("새 비밀번호"), { target: { value: NEW_PASSWORD } });
    fireEvent.change(screen.getByLabelText("새 비밀번호 확인"), { target: { value: NEW_PASSWORD } });

    fireEvent.click(screen.getByRole("button", { name: "비밀번호 변경하기" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("비밀번호 변경에 실패했어요. 잠시 후 다시 시도해 주세요.");
    expect(screen.getByLabelText("새 비밀번호")).toBeInTheDocument();
    expect(mockPush).not.toHaveBeenCalled();
  });

  // 재설정 토큰이 만료됐다(AUTH-011). 공통 문구 「다시 로그인」은 비밀번호를 잊은 사람에게 틀린 안내다.
  it("토큰이 만료됐으면 코드 단계로 되돌리고, 이메일은 잠근 채 새 코드를 받게 한다", async () => {
    mockResetPassword.mockRejectedValue(new ApiRequestError({ status: 401, code: "AUTH-011" }));
    await reachResetStep();
    fireEvent.change(screen.getByLabelText("새 비밀번호"), { target: { value: NEW_PASSWORD } });
    fireEvent.change(screen.getByLabelText("새 비밀번호 확인"), { target: { value: NEW_PASSWORD } });

    fireEvent.click(screen.getByRole("button", { name: "비밀번호 변경하기" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("인증 시간이 지났어요. 인증 코드를 다시 받아 주세요.");
    expect(screen.getByLabelText("이메일")).toHaveValue(EMAIL);
    expect(screen.getByLabelText("이메일")).toHaveAttribute("readonly");
    expect(screen.getByLabelText("인증 코드")).toHaveValue("");
    expect(screen.getByRole("button", { name: "코드 보내기" })).toBeInTheDocument();
    expect(screen.queryByText(/다시 로그인/)).not.toBeInTheDocument();
  });

  it("「처음부터 다시」는 코드 단계의 빈 폼으로 돌아간다", async () => {
    await reachResetStep();

    fireEvent.click(screen.getByRole("button", { name: "처음부터 다시" }));

    expect(screen.getByLabelText("이메일")).toHaveValue("");
    expect(screen.queryByLabelText("새 비밀번호")).not.toBeInTheDocument();
  });
});

describe("로그인으로 돌아가는 길은 원래 가려던 곳을 들고 간다", () => {
  it("코드 단계의 「로그인으로 돌아가기」", () => {
    mockSearchParams = new URLSearchParams("redirectTo=/history");
    render(<ForgotPasswordPage />);

    fireEvent.click(screen.getByRole("button", { name: "로그인으로 돌아가기" }));

    expect(mockPush).toHaveBeenCalledWith("/login?redirectTo=%2Fhistory");
  });

  it("새 비밀번호 단계의 「로그인으로 이동」과, 바꾼 뒤의 이동", async () => {
    mockSearchParams = new URLSearchParams("redirectTo=/history");
    await reachResetStep();

    fireEvent.click(screen.getByRole("button", { name: "로그인으로 이동" }));
    expect(mockPush).toHaveBeenLastCalledWith("/login?redirectTo=%2Fhistory");

    fireEvent.change(screen.getByLabelText("새 비밀번호"), { target: { value: NEW_PASSWORD } });
    fireEvent.change(screen.getByLabelText("새 비밀번호 확인"), { target: { value: NEW_PASSWORD } });
    fireEvent.click(screen.getByRole("button", { name: "비밀번호 변경하기" }));

    await waitFor(() => expect(mockPush).toHaveBeenLastCalledWith("/login?passwordChanged=1&redirectTo=%2Fhistory"));
  });

  it("안전하지 않은 주소는 들고 가지 않는다", () => {
    mockSearchParams = new URLSearchParams("redirectTo=https://evil.example");
    render(<ForgotPasswordPage />);

    fireEvent.click(screen.getByRole("button", { name: "로그인으로 돌아가기" }));

    expect(mockPush).toHaveBeenCalledWith("/login");
  });
});
