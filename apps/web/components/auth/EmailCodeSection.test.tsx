/**
 * 이메일 + 인증 코드 한 덩어리(가입·비밀번호 찾기 공용).
 * 단추는 하나만 보인다 — 보내기 전·만료 뒤엔 「코드 보내기」, 시계가 도는 동안엔 「인증 확인」.
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { EmailCodeSection } from "@/components/auth/EmailCodeSection";
import { sentenceText } from "@/tests/sentenceText";

const START = new Date("2026-12-25T09:00:00+09:00").getTime();

type Props = ComponentProps<typeof EmailCodeSection>;

function setup(overrides: Partial<Props> = {}) {
  const props: Props = {
    email: "new@example.com",
    setEmail: jest.fn(),
    code: "",
    setCode: jest.fn(),
    isSending: false,
    isVerifying: false,
    isVerified: false,
    onSend: jest.fn(async () => true),
    onVerify: jest.fn(async () => true),
    ...overrides,
  };
  const view = render(<EmailCodeSection {...props} />);
  return { props, ...view };
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(START);
});

afterEach(() => {
  jest.useRealTimers();
});

describe("보내기 전", () => {
  it("「코드 보내기」만 있고, 누르면 앞뒤 공백을 뗀 이메일을 넘긴다", async () => {
    const { props } = setup({ email: "  new@example.com " });

    expect(screen.queryByRole("button", { name: "인증 확인" })).not.toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "코드 보내기" }));
    });

    expect(props.onSend).toHaveBeenCalledWith("new@example.com");
    expect(screen.queryByText(/인증 코드가 전송되었어요/)).not.toBeInTheDocument();
  });

  it("보내는 중에는 다시 누를 수 없다", () => {
    setup({ isSending: true });

    expect(screen.getByRole("button", { name: "전송 중…" })).toBeDisabled();
  });

  it("이메일을 치면 값과 변경 알림을 함께 넘긴다", () => {
    const onEmailChange = jest.fn();
    const { props } = setup({ email: "", onEmailChange });

    fireEvent.change(screen.getByLabelText("이메일"), { target: { value: "a@b.co" } });

    expect(props.setEmail).toHaveBeenCalledWith("a@b.co");
    expect(onEmailChange).toHaveBeenCalledWith("a@b.co");
  });

  it("잠근 이메일 칸은 읽기 전용이다", () => {
    setup({ emailLocked: true });

    expect(screen.getByLabelText("이메일")).toHaveAttribute("readonly");
  });
});

describe("코드를 보낸 뒤", () => {
  const sent = { codeExpiresAt: START + 5 * 60 * 1000 };

  it("남은 시간을 05:00 부터 보이고 1초마다 줄인다", () => {
    setup(sent);

    expect(screen.getByText(sentenceText("인증 코드가 전송되었어요. 5분 안에 입력해 주세요."))).toBeInTheDocument();
    expect(screen.getByText("05:00")).toBeInTheDocument();

    act(() => { jest.advanceTimersByTime(1000); });
    expect(screen.getByText("04:59")).toBeInTheDocument();

    act(() => { jest.advanceTimersByTime(59_000); });
    expect(screen.getByText("04:00")).toBeInTheDocument();
  });

  // 화면을 열어 두고 한참 뒤에 코드를 보내도 05:00 에서 시작해야 한다(secondsUntil 주석의 회귀).
  it("화면을 연 지 오래돼도 보낸 시점부터 잰다", () => {
    const view = setup();
    act(() => { jest.advanceTimersByTime(8000); });

    view.rerender(<EmailCodeSection {...view.props} codeExpiresAt={Date.now() + 5 * 60 * 1000} />);

    expect(screen.getByText("05:00")).toBeInTheDocument();
  });

  it("「인증 확인」만 있고, 코드가 비어 있으면 누를 수 없다", () => {
    setup({ ...sent, code: "  " });

    expect(screen.queryByRole("button", { name: /코드 (다시 )?보내기/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "인증 확인" })).toBeDisabled();
  });

  it("누르면 앞뒤 공백을 뗀 이메일과 코드를 넘긴다", async () => {
    const { props } = setup({ ...sent, email: " new@example.com ", code: " VJG4K4 " });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "인증 확인" }));
    });

    expect(props.onVerify).toHaveBeenCalledWith("new@example.com", "VJG4K4");
  });

  it("확인 중에는 다시 누를 수 없다", () => {
    setup({ ...sent, code: "VJG4K4", isVerifying: true });

    expect(screen.getByRole("button", { name: "확인 중…" })).toBeDisabled();
  });

  // 서버 코드는 영숫자 대문자다. 보이는 것만 대문자로 바꾸면 소문자로 친 사람은 다른 값을 보낸다.
  it("친 코드는 대문자로 바꿔 담는다", () => {
    const { props } = setup(sent);

    fireEvent.change(screen.getByLabelText("인증 코드"), { target: { value: "vjg4k4" } });

    expect(props.setCode).toHaveBeenCalledWith("VJG4K4");
  });

  it("코드 오류는 코드 칸에 이어 읽힌다", () => {
    setup({ ...sent, codeError: "인증 코드가 올바르지 않아요." });

    const input = screen.getByLabelText("인증 코드");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAttribute("aria-describedby", "email-code-error");
    expect(screen.getByRole("alert")).toHaveTextContent("인증 코드가 올바르지 않아요.");
  });

  it("5분이 지나면 만료를 알리고 「코드 다시 보내기」로 바뀐다", async () => {
    const { props } = setup({ ...sent, code: "VJG4K4" });

    act(() => { jest.advanceTimersByTime(5 * 60 * 1000 - 1000); });
    expect(screen.getByText("00:01")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "인증 확인" })).toBeInTheDocument();

    act(() => { jest.advanceTimersByTime(1000); });
    expect(screen.getByText(sentenceText("인증 시간이 만료되었어요. 코드를 다시 보내 주세요."))).toBeInTheDocument();
    expect(screen.queryByText("00:00")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "인증 확인" })).not.toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "코드 다시 보내기" }));
    });
    expect(props.onSend).toHaveBeenCalledWith("new@example.com");
  });
});

describe("인증을 마친 뒤", () => {
  it("한 줄만 남기고 코드 칸·단추·시계를 모두 걷는다", () => {
    setup({ isVerified: true, codeExpiresAt: START + 5 * 60 * 1000 });

    expect(screen.getByText("이메일 인증이 완료되었어요.")).toBeInTheDocument();
    expect(screen.queryByLabelText("인증 코드")).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByText("05:00")).not.toBeInTheDocument();
    // 이메일 칸은 남는다 — 고치면 인증이 풀린다.
    expect(screen.getByLabelText("이메일")).toBeInTheDocument();
  });
});
