import { toStoredHexColor } from "@/lib/hexColor";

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
