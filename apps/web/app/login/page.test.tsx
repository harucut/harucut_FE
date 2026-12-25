/**
 * 로그인 화면이 비밀번호를 어디까지 막는가.
 *
 * 서버 `LoginRequest.password` 는 `minLength: 1` 뿐이다(실측). 예전에는 가입용
 * `validatePassword`(8~20자 + 문자 클래스)를 로그인에도 걸어서, **맞는 비밀번호인데 요청이
 * 브라우저를 떠나지 못하고** 화면은 "비밀번호가 올바르지 않다"고 말했다 — 20자를 넘거나
 * `~ " < > | / \ '` 같은 문자가 든 계정(다른 클라이언트·시드·관리자가 만든 계정)이 그랬다.
 * 화면만 봐서는 서버가 거절한 것과 구분되지 않는 회귀라 여기서 못 박는다.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { COMPANY } from "@harucut/shared";
import LoginPage from "@/app/login/page";
import { useGuestTrialStore } from "@/lib/guestTrialStore";
import { sentenceText } from "@/tests/sentenceText";

const mockLoginWithEmail = jest.fn();
const mockReactivateAccount = jest.fn();
const mockDelete = jest.fn();
let mockSearchParams = new URLSearchParams();

const LOGIN_EMAIL = "login@example.com";

/** 25자 — 예전 규칙의 20자 상한을 넘는다. 서버는 받는다. */
const LONG_PASSWORD = "harucut-super-long-pass25";

/** 가입용 문자 클래스에 없는 `~` 와 `"`. 서버는 받는다. */
const SPECIAL_PASSWORD = 'haru~cut"1234';

/** 앞뒤 공백까지 비밀번호의 일부다. 이메일과 달리 잘라내면 다른 비밀번호가 된다. */
const SPACED_PASSWORD = "  harucut pass  ";

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
  useSearchParams: () => mockSearchParams,
}));

// 막힌 계정 분기가 받은 세션을 지우는지 본다. 나머지는 실제 모듈 그대로.
jest.mock("@/lib/clientApi", () => ({
  ...jest.requireActual("@/lib/clientApi"),
  clientApi: { delete: (...args: unknown[]) => mockDelete(...args) },
}));

// 세션 조회 결과만 흉내 낸다. 쓸 수 없는 세션(탈퇴 대기 등)이면 실제 훅처럼 마운트 뒤 그 상태를 알린다.
let mockSessionStatus: string | null = null;
jest.mock("@/hooks/useRedirectIfAuthenticated", () => ({
  useRedirectIfAuthenticated: (_target: string, onUnusable?: (status: string) => void) => {
    const { useEffect } = jest.requireActual<typeof import("react")>("react");
    useEffect(() => {
      if (mockSessionStatus) onUnusable?.(mockSessionStatus);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
  },
}));

// 브랜드 패널은 캔버스(FramePreview)를 그린다. 폼만 필요하다.
jest.mock("@/components/auth/AuthPageShell", () => ({
  AuthPageShell: jest.requireActual("@/tests/stubs").AuthPageShellStub,
}));

jest.mock("@/components/auth/SocialLoginSection", () => ({
  SocialLoginSection: () => <div data-testid="social-login" />,
}));

jest.mock("@/lib/auth/authApi", () => ({
  loginWithEmail: (...args: unknown[]) => mockLoginWithEmail(...args),
  reactivateAccount: (...args: unknown[]) => mockReactivateAccount(...args),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockSessionStatus = null;
  mockSearchParams = new URLSearchParams();
  mockLoginWithEmail.mockResolvedValue({ userStatus: "ACTIVE" });
  mockDelete.mockResolvedValue(undefined);
  /*
    로그인에 성공하면 `window.location.href` 로 이동한다. jsdom 은 실제 이동을 하지 않고
    "Not implemented: navigation" 을 console.error 로 흘린다 — 실패가 아니라 잡음이라 막는다.
  */
  jest.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

/** 로그인 폼을 채우고 제출한다. 빈 값 검증도 봐야 해서 `required` 는 우회한다. */
function submitLogin({ email, password }: { email: string; password: string }) {
  const { container } = render(<LoginPage />);

  fireEvent.change(screen.getByLabelText("이메일"), {
    target: { value: email },
  });
  fireEvent.change(screen.getByLabelText("비밀번호"), {
    target: { value: password },
  });

  // jsdom 은 제출 전 제약 검증(`required`)을 돌리지 않지만, 돌더라도 우리가 보려는 것은
  // 브라우저 기본 동작이 아니라 `handleSubmit` 의 판정이다.
  const form = container.querySelector("form");
  if (!form) throw new Error("로그인 폼을 찾지 못했다");
  form.noValidate = true;

  fireEvent.click(screen.getByRole("button", { name: "로그인" }));
}

describe("LoginPage 비밀번호 검증", () => {
  // 예전 규칙은 여기서 20자 상한에 걸려 요청을 아예 보내지 않았다.
  it("20자를 넘는 비밀번호도 친 그대로 서버로 보낸다", async () => {
    expect(LONG_PASSWORD).toHaveLength(25);

    submitLogin({ email: LOGIN_EMAIL, password: LONG_PASSWORD });

    await waitFor(() =>
      expect(mockLoginWithEmail).toHaveBeenCalledWith(
        LOGIN_EMAIL,
        LONG_PASSWORD,
      ),
    );
  });

  // 예전 규칙은 여기서 문자 클래스에 걸려 "영문, 숫자, 특수문자만" 이라고 말했다.
  it("가입 문자 클래스 밖의 문자가 든 비밀번호도 친 그대로 서버로 보낸다", async () => {
    submitLogin({ email: LOGIN_EMAIL, password: SPECIAL_PASSWORD });

    await waitFor(() =>
      expect(mockLoginWithEmail).toHaveBeenCalledWith(
        LOGIN_EMAIL,
        SPECIAL_PASSWORD,
      ),
    );
  });

  // 이메일은 trim 하지만 비밀번호는 안 한다. 잘라내면 다른 비밀번호를 보내는 것이다.
  it("비밀번호의 앞뒤 공백을 잘라내지 않는다", async () => {
    submitLogin({ email: `  ${LOGIN_EMAIL}  `, password: SPACED_PASSWORD });

    await waitFor(() =>
      expect(mockLoginWithEmail).toHaveBeenCalledWith(
        LOGIN_EMAIL,
        SPACED_PASSWORD,
      ),
    );
  });

  // 서버에 물어볼 것이 없는 유일한 경우. 여기만 화면이 막는다.
  it("빈 비밀번호는 화면에서 막고 서버로 보내지 않는다", async () => {
    submitLogin({ email: LOGIN_EMAIL, password: "" });

    expect(
      await screen.findByText("비밀번호를 입력해 주세요."),
    ).toBeInTheDocument();
    expect(mockLoginWithEmail).not.toHaveBeenCalled();
  });
});

/** 이메일은 서버에 넘기지 않는다 — 필수 이메일 필드라 형식 판정이 화면의 몫이다. */
describe("LoginPage 이메일 검증", () => {
  it("형식이 아닌 이메일은 화면에서 막고 서버로 보내지 않는다", async () => {
    submitLogin({ email: "harucut", password: LONG_PASSWORD });

    expect(
      await screen.findByText("이메일 형식이 올바르지 않습니다."),
    ).toBeInTheDocument();
    expect(mockLoginWithEmail).not.toHaveBeenCalled();
  });

  it("빈 이메일은 화면에서 막고 서버로 보내지 않는다", async () => {
    submitLogin({ email: "   ", password: LONG_PASSWORD });

    expect(
      await screen.findByText("이메일을 입력해 주세요."),
    ).toBeInTheDocument();
    expect(mockLoginWithEmail).not.toHaveBeenCalled();
  });
});

/*
  로그인은 차단·탈퇴 계정에도 성공하고 쿠키까지 준다. 그런데 일반 API 는 전부 막혀서,
  그대로 들여보내면 아무것도 못 하는 홈에 갇힌다.
*/
describe("LoginPage 막힌 계정", () => {
  afterEach(() => {
    useGuestTrialStore.setState({ accessMode: "member" });
  });

  // 정지 계정은 세션을 그대로 둔다. 어디로 가든 프록시가 마이페이지로 돌려보내고, 거기서 로그아웃과 탈퇴를 한다.
  it("BLOCKED 계정은 세션을 지우지 않고 로그인을 마친다", async () => {
    mockLoginWithEmail.mockResolvedValue({ userStatus: "BLOCKED" });
    useGuestTrialStore.setState({ accessMode: "guest" });

    submitLogin({ email: LOGIN_EMAIL, password: LONG_PASSWORD });

    await waitFor(() => expect(useGuestTrialStore.getState().accessMode).toBe("member"));
    expect(mockDelete).not.toHaveBeenCalledWith("/api/client/logout");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each(["DELETED"])(
    "%s 계정은 받은 세션을 지우고 이 화면에서 이유와 문의처를 말한다",
    async (userStatus) => {
      mockLoginWithEmail.mockResolvedValue({ userStatus });
      useGuestTrialStore.setState({ accessMode: "guest" });

      submitLogin({ email: LOGIN_EMAIL, password: LONG_PASSWORD });

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "이용이 제한된 계정이에요. 고객센터로 문의해 주세요.",
      );
      expect(screen.getByRole("link", { name: COMPANY.email })).toHaveAttribute(
        "href",
        `mailto:${COMPANY.email}`,
      );
      expect(mockDelete).toHaveBeenCalledWith("/api/client/logout");
      // 로그인을 마친 것이 아니다 — 체험 중이던 사람은 체험 상태 그대로 남는다.
      expect(useGuestTrialStore.getState().accessMode).toBe("guest");
    },
  );
});

/**
 * 서버가 로그인을 거절했을 때 어느 자리에 무엇을 말하는가.
 * 칸에서 생긴 오류는 그 칸 아래에, 칸과 상관없는 것만 폼 위 상자에 둔다.
 */
describe("LoginPage 로그인 실패 안내", () => {
  const { ApiRequestError } = jest.requireActual<typeof import("@/lib/clientApi")>("@/lib/clientApi");
  const reject = (code: string, status: number) =>
    mockLoginWithEmail.mockRejectedValue(new ApiRequestError({ status, code, apiMessage: "server says no" }));

  it("비밀번호가 틀리면(AUTH-001) 비밀번호 칸 아래에 말하고 두 칸을 함께 빨갛게 한다", async () => {
    reject("AUTH-001", 401);

    submitLogin({ email: LOGIN_EMAIL, password: LONG_PASSWORD });

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("이메일 또는 비밀번호가 올바르지 않아요.");
    expect(screen.getByLabelText("비밀번호")).toHaveAttribute("aria-describedby", alert.id);
    expect(screen.getByLabelText("비밀번호")).toHaveAttribute("aria-invalid", "true");
    // 어느 쪽이 틀렸는지 서버가 말하지 않는다 — 이메일 칸도 빨갛게 하되 문장은 한 번만.
    expect(screen.getByLabelText("이메일")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
  });

  it.each([
    ["AUTH-004", 403, "이메일 인증을 먼저 완료해 주세요."],
    ["AUTH-020", 404, "가입되지 않은 계정이에요."],
  ])("%s 는 이메일 칸 아래에 말하고 비밀번호 칸은 그대로 둔다", async (code, status, message) => {
    reject(code, status);

    submitLogin({ email: LOGIN_EMAIL, password: LONG_PASSWORD });

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(message);
    expect(screen.getByLabelText("이메일")).toHaveAttribute("aria-describedby", alert.id);
    expect(screen.getByLabelText("이메일")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("비밀번호")).not.toHaveAttribute("aria-invalid", "true");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
  });

  it("칸과 상관없는 실패(서버 오류)는 폼 위 상자에 말하고 어느 칸도 빨갛게 하지 않는다", async () => {
    reject("GEN-091", 500);

    submitLogin({ email: LOGIN_EMAIL, password: LONG_PASSWORD });

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("서버에 문제가 생겼어요. 잠시 후 다시 시도해 주세요.");
    expect(screen.getByLabelText("이메일")).not.toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("비밀번호")).not.toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("이메일")).not.toHaveAttribute("aria-describedby");
    expect(screen.getByLabelText("비밀번호")).not.toHaveAttribute("aria-describedby");
  });

  it.each<[string, () => unknown]>([
    ["서버가 모르는 코드로 거절", () => new ApiRequestError({ status: 500, code: "ZZZ-999", apiMessage: "boom" })],
    ["코드 없는 실패(빈 응답 등)", () => new Error("empty response")],
  ])("%s 이면 비밀번호 탓으로 말하지 않는다", async (_label, makeError) => {
    mockLoginWithEmail.mockRejectedValue(makeError());

    submitLogin({ email: LOGIN_EMAIL, password: LONG_PASSWORD });

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("로그인하지 못했어요. 잠시 후 다시 시도해 주세요.");
    expect(alert).not.toHaveTextContent("비밀번호");
    expect(screen.getByLabelText("비밀번호")).not.toHaveAttribute("aria-invalid", "true");
  });

  it("거절된 뒤에는 단추가 다시 눌리고, 들여보내지도 체험 상태를 바꾸지도 않는다", async () => {
    reject("AUTH-001", 401);
    useGuestTrialStore.setState({ accessMode: "guest" });

    submitLogin({ email: LOGIN_EMAIL, password: LONG_PASSWORD });

    await screen.findByRole("alert");
    expect(screen.getByRole("button", { name: "로그인" })).toBeEnabled();
    expect(useGuestTrialStore.getState().accessMode).toBe("guest");
    expect(mockDelete).not.toHaveBeenCalled();
  });
});

/** 소셜 콜백이 `?error=` 로 끝나면 이 화면으로 돌려보낸다. alert 는 닫으면 사라져 폼 위에 남긴다. */
describe("LoginPage 소셜 로그인 실패 안내", () => {
  it("socialError=1 로 오면 실패 이유를 폼 위에 띄운다", () => {
    mockSearchParams = new URLSearchParams("socialError=1&redirectTo=%2Fhistory");

    render(<LoginPage />);

    // 한 문장이다 — 다시 시도할 단추가 바로 아래 있다(2026-11-14).
    expect(screen.getByRole("alert").textContent).toBe("로그인을 마치지 못했어요.");
  });

  it("socialError 가 없으면 아무 안내도 띄우지 않는다", () => {
    render(<LoginPage />);

    expect(screen.queryByRole("alert")).toBeNull();
  });
});

/*
  탈퇴 대기 계정은 로그인한 뒤 모달로 탈퇴를 취소할지 묻는다(2026-11-14). 예전에는 브라우저 확인창이었고,
  거절하면 「탈퇴 취소 후 다시 로그인할 수 있어요」를 띄웠다. 소셜로 들어온 계정은 묻는 자리가 없었다.
*/
describe("LoginPage 탈퇴 대기 계정", () => {
  const recoveryDialog = () => screen.findByRole("dialog", { name: "탈퇴를 취소할까요?" });

  it("이메일로 로그인하면 모달로 묻고, 브라우저 확인창은 쓰지 않는다", async () => {
    const confirmSpy = jest.spyOn(window, "confirm");
    mockLoginWithEmail.mockResolvedValue({ userStatus: "DELETED_REQUESTED" });

    submitLogin({ email: LOGIN_EMAIL, password: LONG_PASSWORD });

    expect(await recoveryDialog()).toBeInTheDocument();
    expect(confirmSpy).not.toHaveBeenCalled();
    // 아직 아무것도 고르지 않았다 — 세션을 지우지 않는다.
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it("탈퇴 취소하기를 누르면 복구하고 조용히 다시 로그인해 들어간다", async () => {
    mockLoginWithEmail.mockResolvedValueOnce({ userStatus: "DELETED_REQUESTED" }).mockResolvedValueOnce({ userStatus: "ACTIVE" });
    mockReactivateAccount.mockResolvedValue(undefined);
    useGuestTrialStore.setState({ accessMode: "guest" });

    submitLogin({ email: LOGIN_EMAIL, password: LONG_PASSWORD });
    fireEvent.click(await screen.findByRole("button", { name: "탈퇴 취소하기" }));

    await waitFor(() => expect(useGuestTrialStore.getState().accessMode).toBe("member"));
    expect(mockReactivateAccount).toHaveBeenCalledTimes(1);
    expect(mockLoginWithEmail).toHaveBeenNthCalledWith(2, LOGIN_EMAIL, LONG_PASSWORD);
    useGuestTrialStore.setState({ accessMode: "member" });
  });

  it("로그아웃을 고르면 세션만 지우고 아무 문구도 남기지 않는다", async () => {
    mockLoginWithEmail.mockResolvedValue({ userStatus: "DELETED_REQUESTED" });

    submitLogin({ email: LOGIN_EMAIL, password: LONG_PASSWORD });
    fireEvent.click(await screen.findByRole("button", { name: "로그아웃" }));

    await waitFor(() => expect(mockDelete).toHaveBeenCalledWith("/api/client/logout"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(mockReactivateAccount).not.toHaveBeenCalled();
  });

  it("소셜 등으로 이미 탈퇴 대기 세션이 있으면 화면을 열자마자 묻고, 복구 뒤 다시 로그인해 달라고 한다", async () => {
    mockSessionStatus = "DELETED_REQUESTED";
    mockReactivateAccount.mockResolvedValue(undefined);

    render(<LoginPage />);
    fireEvent.click(await screen.findByRole("button", { name: "탈퇴 취소하기" }));

    expect(await screen.findByText(sentenceText("탈퇴를 취소했어요. 다시 로그인해 주세요."))).toBeInTheDocument();
    expect(mockReactivateAccount).toHaveBeenCalledTimes(1);
    // 지금 토큰은 옛 상태라 쓸 수 없다 — 지우고 다시 로그인하게 한다.
    expect(mockDelete).toHaveBeenCalledWith("/api/client/logout");
    expect(mockLoginWithEmail).not.toHaveBeenCalled();
  });
});

