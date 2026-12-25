import { isHexColor, toStoredHexColor } from "@/lib/hexColor";

describe("toStoredHexColor — 편집기가 저장하는 색 꼴('#' 없는 소문자 6자리)", () => {
  it.each([
    ["#FAFAF7", "fafaf7"],
    ["FAFAF7", "fafaf7"],
    ["fafaf7", "fafaf7"],
    ["  #18181A  ", "18181a"],
  ])("6자리 %p 는 '#' 을 떼고 소문자로 만든다", (input, expected) => {
    expect(toStoredHexColor(input)).toBe(expected);
  });

  it.each([
    ["#abc", "aabbcc"],
    ["ABC", "aabbcc"],
    ["#f0F", "ff00ff"],
  ])("3자리 %p 는 글자마다 두 번씩 늘린다", (input, expected) => {
    expect(toStoredHexColor(input)).toBe(expected);
  });

  it.each([
    ["#12", "120000"],
    ["#1234", "123400"],
    ["#12345", "123450"],
    ["a", "a00000"],
  ])("3자리도 6자리도 아닌 %p 는 뒤를 0 으로 채운다", (input, expected) => {
    expect(toStoredHexColor(input)).toBe(expected);
  });

  it("6자리를 넘으면 앞 6자리만 쓴다(알파 채널을 버린다)", () => {
    expect(toStoredHexColor("#11223344")).toBe("112233");
  });

  it.each([
    ["#gg1122", "112200"],
    ["rgb(1,2,3)", "b12300"],
    ["zzz", "000000"],
    ["12-34-56", "123456"],
  ])("16진수가 아닌 글자는 버린다: %p", (input, expected) => {
    expect(toStoredHexColor(input)).toBe(expected);
  });

  it("'#' 은 맨 앞 하나만 뗀다 — 나머지는 16진수가 아니라서 버려진다", () => {
    expect(toStoredHexColor("##abcdef")).toBe("abcdef");
  });

  it.each([[""], ["   "], ["#"], [undefined]])("비었으면(%p) 검정이다", (input) => {
    expect(toStoredHexColor(input)).toBe("000000");
  });
});

// 서버가 받는 배경색 형식이자 행사 꾸미기 색의 형식. 비회원 인계 보관물(pendingGuestSave)과 행사 테마(pageTheme)가 같이 쓴다.
describe("isHexColor — '#' 붙은 6자리만", () => {
  it.each(["#000000", "#ffffff", "#FFFFFF", "#18181a", "#AbCdEf"])("%p 는 색이다", (value) => {
    expect(isHexColor(value)).toBe(true);
  });

  it.each([
    ["'#' 없음", "ffffff"],
    ["3자리", "#fff"],
    ["7자리", "#fffffff"],
    ["8자리(알파)", "#ffffffff"],
    ["16진수 아닌 글자", "#gggggg"],
    ["앞 공백", " #ffffff"],
    ["뒤 줄바꿈", "#ffffff\n"],
    ["이름 색", "red"],
    ["CSS 끼워 넣기", "#ffffff;background:url(x)"],
    ["빈 글자", ""],
    ["null", null],
    ["undefined", undefined],
    ["숫자", 0xffffff],
    ["객체", { toString: () => "#ffffff" }],
  ])("%s 은 색이 아니다", (_label, value) => {
    expect(isHexColor(value)).toBe(false);
  });
});
