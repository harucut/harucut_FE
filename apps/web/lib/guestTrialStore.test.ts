import { isGuestVisitor, useGuestTrialStore } from "@/lib/guestTrialStore";

/*
  체험 쿠키는 프록시(`proxy.ts`)가 같은 이름·값으로 읽는다. 이름이나 값이 달라지면
  체험을 시작한 사람이 보호 경로에서 로그인으로 튕긴다.
*/
const COOKIE = "harucut_guest_trial";
const initial = useGuestTrialStore.getState();

function expireAllCookies() {
  for (const chunk of document.cookie.split(";")) {
    const name = chunk.split("=")[0].trim();
    if (name) document.cookie = `${name}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT`;
  }
}

let written: string[];

beforeEach(() => {
  expireAllCookies();
  useGuestTrialStore.setState(initial, true);
  written = [];
  const real = Object.getOwnPropertyDescriptor(Document.prototype, "cookie")!;
  jest.spyOn(document, "cookie", "set").mockImplementation((value: string) => {
    written.push(value);
    real.set!.call(document, value);
  });
});

afterEach(() => jest.restoreAllMocks());

it("처음에는 회원으로 읽히고, 아직 쿠키를 읽지 않았다고 말한다", () => {
  expect(useGuestTrialStore.getState()).toMatchObject({ accessMode: "member", hydrated: false, notice: null });
});

describe("체험 시작·종료", () => {
  it("시작하면 7일짜리 쿠키를 심고 비회원으로 확정한다(http 에서는 Secure 없이)", () => {
    useGuestTrialStore.getState().setNotice({ title: "t", message: "m", actions: [] });

    useGuestTrialStore.getState().enterGuestMode();

    expect(written).toEqual([`${COOKIE}=1; path=/; max-age=604800; SameSite=Lax`]);
    expect(document.cookie).toContain(`${COOKIE}=1`);
    expect(useGuestTrialStore.getState()).toMatchObject({ accessMode: "guest", hydrated: true, notice: null });
  });

  it("끝내면 쿠키를 만료시키고 회원으로 돌린다", () => {
    useGuestTrialStore.getState().enterGuestMode();
    written = [];
    useGuestTrialStore.getState().setNotice({ title: "t", message: "m", actions: [] });

    useGuestTrialStore.getState().exitGuestMode();

    expect(written).toEqual([`${COOKIE}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax`]);
    expect(document.cookie).not.toContain(COOKIE);
    expect(useGuestTrialStore.getState()).toMatchObject({ accessMode: "member", hydrated: true, notice: null });
  });
});

describe("쿠키 읽기", () => {
  it.each([
    ["체험 쿠키 하나", [`${COOKIE}=1`], "guest"],
    ["다른 쿠키 사이에 낌", ["a=1", `${COOKIE}=1`, "z=9"], "guest"],
    ["쿠키 없음", [], "member"],
    ["값이 1 이 아님", [`${COOKIE}=0`], "member"],
    ["값이 true", [`${COOKIE}=true`], "member"],
    ["값이 11", [`${COOKIE}=11`], "member"],
    ["이름이 뒤에만 겹침", [`x_${COOKIE}=1`], "member"],
    ["이름이 앞에만 겹침", [`${COOKIE}_old=1`], "member"],
  ] as const)("%s → %s", (_label, cookies, mode) => {
    for (const cookie of cookies) document.cookie = `${cookie}; path=/`;

    // 스토어가 읽기 전에는 쿠키를 직접 보고 답한다 — 상태는 건드리지 않는다.
    expect(isGuestVisitor()).toBe(mode === "guest");
    expect(useGuestTrialStore.getState().hydrated).toBe(false);

    useGuestTrialStore.getState().hydrateGuestMode();
    expect(useGuestTrialStore.getState()).toMatchObject({ accessMode: mode, hydrated: true });
    expect(isGuestVisitor()).toBe(mode === "guest");
  });

  it("읽은 뒤에는 쿠키가 아니라 스토어의 값으로 답한다", () => {
    useGuestTrialStore.getState().hydrateGuestMode();
    document.cookie = `${COOKIE}=1; path=/`;
    expect(isGuestVisitor()).toBe(false);

    useGuestTrialStore.getState().enterGuestMode();
    expireAllCookies();
    expect(isGuestVisitor()).toBe(true);
  });

  it("쿠키를 읽을 때 안내는 건드리지 않는다", () => {
    const notice = { title: "t", message: "m", actions: [] };
    useGuestTrialStore.getState().setNotice(notice);
    useGuestTrialStore.getState().hydrateGuestMode();
    expect(useGuestTrialStore.getState().notice).toBe(notice);
  });
});

describe("안내", () => {
  it("막힌 화면 안내는 되는 것·안 되는 것과 두 갈래 버튼을 싣는다", () => {
    useGuestTrialStore.getState().showGuestRestrictedNotice();

    expect(useGuestTrialStore.getState().notice).toEqual({
      title: "지금은 체험 기능만 이용할 수 있어요",
      message:
        "체험 중에는 사진 촬영, 이미지 다운로드만 이용할 수 있어요. " +
        "갤러리에서 사진 불러오기, 보정 필터 고르기, 링크 공유, 기록 보관, 프레임 만들기는 로그인 후에 이용할 수 있어요.",
      actions: [
        { id: "go-login", label: "로그인하기" },
        { id: "go-shoot", label: "촬영 계속하기", variant: "secondary" },
      ],
    });
  });

  it("닫으면 비우고, 체험 상태는 그대로 둔다", () => {
    useGuestTrialStore.getState().enterGuestMode();
    useGuestTrialStore.getState().showGuestRestrictedNotice();
    useGuestTrialStore.getState().clearNotice();
    expect(useGuestTrialStore.getState()).toMatchObject({ notice: null, accessMode: "guest", hydrated: true });
  });
});
