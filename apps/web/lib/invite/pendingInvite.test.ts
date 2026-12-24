import { clearInviteToken, isInviteToken, readInviteToken, stashInviteToken } from "@/lib/invite/pendingInvite";

// 초대 토큰은 로그인하러 다녀오는 동안 이 탭에만 둔다. 키가 바뀌면 로그인 뒤 초대를 잃는다.
const KEY = "harucut:pending-invite";
const TOKEN = "abcDEF0123456789_-abcDEF0123456789_-abcDEF0";

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
});

afterEach(() => jest.restoreAllMocks());

describe("isInviteToken — 모양만 본다", () => {
  it.each([
    ["20자(하한)", "a".repeat(20), true],
    ["128자(상한)", "A".repeat(128), true],
    ["base64url 글자", TOKEN, true],
    ["19자", "a".repeat(19), false],
    ["129자", "a".repeat(129), false],
    ["빈 글자", "", false],
    ["base64 의 + /", `${"a".repeat(20)}+/`, false],
    ["= 채움", `${"a".repeat(20)}==`, false],
    ["빈칸이 낌", `${"a".repeat(10)} ${"a".repeat(10)}`, false],
    ["끝에 줄바꿈", `${"a".repeat(20)}\n`, false],
    ["한글", "가".repeat(20), false],
  ])("%s → %s", (_label, value, expected) => {
    expect(isInviteToken(value)).toBe(expected);
  });
});

describe("탭에 잠깐 두기", () => {
  it("이 탭의 sessionStorage 에만 두고 그대로 돌려준다(localStorage 에는 안 남긴다)", () => {
    stashInviteToken(TOKEN);
    expect(window.sessionStorage.getItem(KEY)).toBe(TOKEN);
    expect(window.localStorage.length).toBe(0);
    expect(readInviteToken()).toBe(TOKEN);
    // 읽어도 지우지 않는다 — 수락·거절·오류에서 따로 지운다.
    expect(readInviteToken()).toBe(TOKEN);
  });

  it("지우면 없다", () => {
    stashInviteToken(TOKEN);
    clearInviteToken();
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
    expect(readInviteToken()).toBeNull();
  });

  it("둔 적이 없으면 null", () => {
    expect(readInviteToken()).toBeNull();
  });

  // 두는 쪽은 모양을 보지 않는다. 읽는 쪽이 거른다 — 손으로 바뀐 값이 서버로 가지 않게.
  it.each([["너무 짧음", "short"], ["빈 글자", ""], ["모양이 다름", `${"a".repeat(20)}<script>`]])(
    "토큰 모양이 아닌 값(%s)은 읽을 때 null 이고, 보관물은 그대로 둔다",
    (_label, value) => {
      stashInviteToken(value);
      expect(window.sessionStorage.getItem(KEY)).toBe(value);
      expect(readInviteToken()).toBeNull();
      expect(window.sessionStorage.getItem(KEY)).toBe(value);
    },
  );

  it("저장소가 막혀 있어도 던지지 않는다", () => {
    for (const method of ["setItem", "getItem", "removeItem"] as const) {
      jest.spyOn(Storage.prototype, method).mockImplementation(() => { throw new Error("blocked"); });
    }
    expect(() => stashInviteToken(TOKEN)).not.toThrow();
    expect(readInviteToken()).toBeNull();
    expect(() => clearInviteToken()).not.toThrow();
  });
});
