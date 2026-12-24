/**
 * 가입 화면의 동의를 로그인까지 들고 있는 보관소.
 *
 * 여기서 조용히 틀리면 사용자는 [필수] 체크박스를 눌러 가입했는데 서버 장부에는
 * 아무 기록도 남지 않는다 — 동의 이력은 "법적 증빙용"이라 나중에 만들어 넣을 수 없다.
 * 반대로 주인을 잃은 보관물이 남으면 고른 적 없는 계정에 기록이 붙고, 그건 지울 수도 없다.
 */
import {
  clearPendingTermsConsent,
  clearPendingTermsConsentIfUnchanged,
  getPendingTermsConsent,
  isSameConsentAccount,
  PENDING_TERMS_CONSENT_TTL_MS,
  setPendingTermsConsent,
} from "@/lib/pendingTermsConsent";

const NOW = 1_700_000_000_000;
const EMAIL = "signup@example.com";

const ITEMS = [
  { code: "tos", agreed: true },
  { code: "privacy", agreed: true },
  { code: "marketing", agreed: false },
];

beforeEach(() => {
  window.localStorage.clear();
  jest.restoreAllMocks();
});

describe("pendingTermsConsent", () => {
  it("가입 이메일과 함께 보관했다가 그대로 돌려준다", () => {
    expect(setPendingTermsConsent(ITEMS, EMAIL, NOW)).toBe(true);
    expect(getPendingTermsConsent(NOW)).toEqual({
      items: ITEMS,
      email: EMAIL,
    });
  });

  it("빈 목록은 보관하지 않는다", () => {
    expect(setPendingTermsConsent([], EMAIL, NOW)).toBe(false);
    expect(getPendingTermsConsent(NOW)).toBeNull();
  });

  // 주인을 모르면 대조할 것이 없어 아무 계정에나 붙는다. 차라리 안 남긴다.
  it("이메일이 없으면 보관하지 않는다", () => {
    expect(setPendingTermsConsent(ITEMS, "", NOW)).toBe(false);
    expect(setPendingTermsConsent(ITEMS, "   ", NOW)).toBe(false);
    expect(getPendingTermsConsent(NOW)).toBeNull();
  });

  // 사파리 사생활 보호 모드 등은 setItem 이 조용히 아무것도 안 한다.
  it("쓰기가 실제로 남지 않으면 실패로 본다", () => {
    jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => {});
    expect(setPendingTermsConsent(ITEMS, EMAIL, NOW)).toBe(false);
  });

  // 공용 기기에서 오래 묵은 선택이 그대로 장부에 오르는 것을 막는다.
  /*
    `savedAt` 이 성한 숫자가 아니면 기한을 셀 수 없다. 숫자일 때만 검사하면 이 값들이
    기한 검사를 통째로 건너뛰고 정상으로 돌아온다 — 여기 값은 **법적 동의 이력**으로
    서버에 올라가므로(`TermsConsentBridge`), 하루가 한참 지난 선택 약관이 다음 사람의
    동의로 제출될 수 있다. 미래 시각은 나이가 늘 음수라 영영 안 지워진다.
  */
  it.each([
    ["없는", { items: ITEMS, email: EMAIL }],
    ["NaN 인", { items: ITEMS, email: EMAIL, savedAt: Number.NaN }],
    ["문자열인", { items: ITEMS, email: EMAIL, savedAt: String(NOW) }],
    ["한참 미래인", { items: ITEMS, email: EMAIL, savedAt: NOW + 60 * 60 * 1000 }],
  ])("savedAt 이 %s 보관물은 없는 것으로 보고 지운다", (_case, stored) => {
    window.localStorage.setItem(
      "harucut:pending-terms-consent:v1",
      JSON.stringify(stored),
    );

    expect(getPendingTermsConsent(NOW)).toBeNull();
    expect(
      window.localStorage.getItem("harucut:pending-terms-consent:v1"),
    ).toBeNull();
  });

  it("기한이 지난 보관물은 없는 것으로 보고 지운다", () => {
    setPendingTermsConsent(ITEMS, EMAIL, NOW);

    expect(
      getPendingTermsConsent(NOW + PENDING_TERMS_CONSENT_TTL_MS - 1),
    ).not.toBeNull();
    expect(
      getPendingTermsConsent(NOW + PENDING_TERMS_CONSENT_TTL_MS + 1),
    ).toBeNull();
    // 지웠으므로 시계를 되돌려도 살아나지 않는다.
    expect(getPendingTermsConsent(NOW)).toBeNull();
  });

  it("모양이 깨진 보관물은 버린다", () => {
    window.localStorage.setItem(
      "harucut:pending-terms-consent:v1",
      JSON.stringify({ items: [{ code: "tos" }], email: EMAIL, savedAt: NOW }),
    );
    expect(getPendingTermsConsent(NOW)).toBeNull();
  });

  // 이메일이 빠진 보관물은 주인을 확인할 방법이 없다.
  it("이메일이 빠진 보관물은 버린다", () => {
    window.localStorage.setItem(
      "harucut:pending-terms-consent:v1",
      JSON.stringify({ items: ITEMS, savedAt: NOW }),
    );
    expect(getPendingTermsConsent(NOW)).toBeNull();
    expect(
      window.localStorage.getItem("harucut:pending-terms-consent:v1"),
    ).toBeNull();
  });

  it("지우면 남지 않는다", () => {
    setPendingTermsConsent(ITEMS, EMAIL, NOW);
    clearPendingTermsConsent();
    expect(getPendingTermsConsent(NOW)).toBeNull();
  });
});

/*
  보관 키는 같은 origin 의 모든 탭이 함께 쓴다. 읽어 둔 뒤 한참 있다가 지우는 쪽
  (`TermsConsentBridge` 의 재동의 화면)이 그 사이 들어온 **다른 사람의 아직 제출되지 않은
  동의**를 지우지 않게 한다. 동의 이력은 나중에 만들어 넣을 수 없다.
*/
describe("clearPendingTermsConsentIfUnchanged", () => {
  it("읽었던 그대로면 지운다", () => {
    setPendingTermsConsent(ITEMS, EMAIL, NOW);
    const mine = getPendingTermsConsent(NOW)!;

    expect(clearPendingTermsConsentIfUnchanged(mine)).toBe(true);
    expect(getPendingTermsConsent(NOW)).toBeNull();
  });

  it("다른 탭이 새 계정 것으로 바꿔 넣었으면 지우지 않는다", () => {
    setPendingTermsConsent(ITEMS, EMAIL, NOW);
    const mine = getPendingTermsConsent(NOW)!;
    setPendingTermsConsent(ITEMS, "newcomer@example.com", NOW);

    expect(clearPendingTermsConsentIfUnchanged(mine)).toBe(false);
    expect(getPendingTermsConsent(NOW)).toEqual({
      items: ITEMS,
      email: "newcomer@example.com",
    });
  });

  // 계정만 보면 "같은 계정의 다른 선택"을 내 것으로 오인한다.
  it("고른 값이 달라졌으면 지우지 않는다", () => {
    setPendingTermsConsent(ITEMS, EMAIL, NOW);
    const mine = getPendingTermsConsent(NOW)!;
    setPendingTermsConsent([{ code: "tos", agreed: true }], EMAIL, NOW);

    expect(clearPendingTermsConsentIfUnchanged(mine)).toBe(false);
    expect(getPendingTermsConsent(NOW)).not.toBeNull();
  });

  // 못 읽는 값은 내 것인지 알 수 없다. 모르면 손대지 않는다.
  it("모양이 깨진 값은 손대지 않는다", () => {
    const mine = { items: ITEMS, email: EMAIL };
    window.localStorage.setItem("harucut:pending-terms-consent:v1", "{");

    expect(clearPendingTermsConsentIfUnchanged(mine)).toBe(false);
    expect(
      window.localStorage.getItem("harucut:pending-terms-consent:v1"),
    ).toBe("{");
  });
});

describe("isSameConsentAccount", () => {
  // 가입 폼에 친 문자열과 서버가 돌려주는 이메일의 표기가 늘 같지는 않다.
  it("대소문자·앞뒤 공백 차이는 같은 계정으로 본다", () => {
    expect(isSameConsentAccount(" Signup@Example.com ", EMAIL)).toBe(true);
  });

  it("다른 계정은 다른 계정으로 본다", () => {
    expect(isSameConsentAccount("other@example.com", EMAIL)).toBe(false);
  });

  // 빈 값끼리 "같다"고 답하면 주인 없는 보관물이 통과한다.
  it("빈 값은 어느 계정과도 같지 않다", () => {
    expect(isSameConsentAccount("", "")).toBe(false);
    expect(isSameConsentAccount("  ", EMAIL)).toBe(false);
  });
});

/*
  3차 정리(2026-12-25) — 실행된 적 없던 모양 검사를 표로 묶는다.
  여기 값은 법적 동의 이력으로 서버에 올라간다. 모양이 어긋난 것을 하나라도 통과시키면 그대로 제출된다.
*/
describe("보관물의 모양 검사", () => {
  const KEY = "harucut:pending-terms-consent:v1";
  const put = (value: unknown) => window.localStorage.setItem(KEY, typeof value === "string" ? value : JSON.stringify(value));

  it.each([
    ["JSON 이 아님", "{"],
    ["null", "null"],
    ["글자", '"tos"'],
    ["items 가 배열이 아님", { items: { 0: ITEMS[0] }, email: EMAIL, savedAt: NOW }],
    ["items 가 비었음", { items: [], email: EMAIL, savedAt: NOW }],
    ["항목이 null", { items: [null], email: EMAIL, savedAt: NOW }],
    ["항목이 글자", { items: ["tos"], email: EMAIL, savedAt: NOW }],
    ["항목 하나만 깨짐", { items: [...ITEMS, { code: "x" }], email: EMAIL, savedAt: NOW }],
    ["code 가 숫자", { items: [{ code: 1, agreed: true }], email: EMAIL, savedAt: NOW }],
    ["code 가 빈칸뿐", { items: [{ code: "  ", agreed: true }], email: EMAIL, savedAt: NOW }],
    ["agreed 가 글자", { items: [{ code: "tos", agreed: "true" }], email: EMAIL, savedAt: NOW }],
    ["agreed 가 1", { items: [{ code: "tos", agreed: 1 }], email: EMAIL, savedAt: NOW }],
    ["email 이 숫자", { items: ITEMS, email: 7, savedAt: NOW }],
    ["email 이 빈칸뿐", { items: ITEMS, email: "   ", savedAt: NOW }],
  ])("%s → 돌려주지 않고 지운다", (_label, value) => {
    put(value);
    expect(getPendingTermsConsent(NOW)).toBeNull();
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it("보관할 때 이메일은 소문자·앞뒤 빈칸 없이 남긴다", () => {
    expect(setPendingTermsConsent(ITEMS, "  SignUp@Example.COM ", NOW)).toBe(true);
    expect(JSON.parse(window.localStorage.getItem(KEY)!)).toEqual({ items: ITEMS, email: EMAIL, savedAt: NOW });
  });

  it("모르는 필드가 더 있어도 고른 값과 이메일만 돌려준다", () => {
    put({ items: ITEMS, email: EMAIL, savedAt: NOW, extra: "x" });
    expect(getPendingTermsConsent(NOW)).toEqual({ items: ITEMS, email: EMAIL });
  });

  it("저장소가 던지면 보관은 false, 꺼내기는 null", () => {
    jest.spyOn(Storage.prototype, "removeItem").mockImplementation(() => { throw new Error("blocked"); });
    jest.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    expect(setPendingTermsConsent(ITEMS, EMAIL, NOW)).toBe(false);
    expect(getPendingTermsConsent(NOW)).toBeNull();
    expect(() => clearPendingTermsConsent()).not.toThrow();
    expect(clearPendingTermsConsentIfUnchanged({ items: ITEMS, email: EMAIL })).toBe(false);
  });
});

describe("clearPendingTermsConsentIfUnchanged 의 모양 검사", () => {
  const KEY = "harucut:pending-terms-consent:v1";
  const mine = { items: ITEMS, email: EMAIL };

  // 내 것인지 확인할 수 없는 값은 손대지 않는다 — 다음 회차의 꺼내기가 버린다.
  it.each([
    ["null", "null"],
    ["숫자", "7"],
    ["email 없음", JSON.stringify({ items: ITEMS })],
    ["email 이 숫자", JSON.stringify({ items: ITEMS, email: 7 })],
    ["items 없음", JSON.stringify({ email: EMAIL })],
    ["items 가 글자", JSON.stringify({ email: EMAIL, items: "tos" })],
    ["항목 수가 적음", JSON.stringify({ email: EMAIL, items: ITEMS.slice(0, 2) })],
    ["항목 수가 많음", JSON.stringify({ email: EMAIL, items: [...ITEMS, { code: "x", agreed: true }] })],
    ["항목이 null", JSON.stringify({ email: EMAIL, items: [null, ITEMS[1], ITEMS[2]] })],
    ["순서가 다름", JSON.stringify({ email: EMAIL, items: [ITEMS[1], ITEMS[0], ITEMS[2]] })],
    ["code 가 다름", JSON.stringify({ email: EMAIL, items: [{ code: "tos2", agreed: true }, ITEMS[1], ITEMS[2]] })],
  ])("%s → 지우지 않는다", (_label, raw) => {
    window.localStorage.setItem(KEY, raw);
    expect(clearPendingTermsConsentIfUnchanged(mine)).toBe(false);
    expect(window.localStorage.getItem(KEY)).toBe(raw);
  });

  it("보관물이 없으면 false", () => {
    expect(clearPendingTermsConsentIfUnchanged(mine)).toBe(false);
  });

  it("이메일 표기만 다르고 savedAt 이 없어도 계정·값이 같으면 지운다", () => {
    window.localStorage.setItem(KEY, JSON.stringify({ email: " SIGNUP@example.com", items: ITEMS }));
    expect(clearPendingTermsConsentIfUnchanged(mine)).toBe(true);
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });
});
