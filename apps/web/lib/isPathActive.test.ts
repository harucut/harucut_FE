import { isPathActive } from "@/lib/isPathActive";

describe("isPathActive — 메뉴가 켜지는 조건", () => {
  it("같은 주소면 켜진다", () => {
    expect(isPathActive("/home", "/home")).toBe(true);
  });

  it("그 아래 화면이면 켜진다", () => {
    expect(isPathActive("/studio/events/42", "/studio")).toBe(true);
    expect(isPathActive("/mypage/policies", "/mypage")).toBe(true);
  });

  it("이름이 같은 글자로 시작할 뿐인 다른 화면은 켜지지 않는다", () => {
    expect(isPathActive("/homework", "/home")).toBe(false);
    expect(isPathActive("/theme-gallery", "/theme")).toBe(false);
  });

  it("위 화면에 있다고 아래 메뉴가 켜지지 않는다", () => {
    expect(isPathActive("/studio", "/studio/events")).toBe(false);
  });

  it("다른 화면이면 꺼진다", () => {
    expect(isPathActive("/history", "/home")).toBe(false);
  });

  it("끝에 빗금이 붙은 주소는 같은 화면으로 치지 않되 아래 화면으로는 친다", () => {
    expect(isPathActive("/home/", "/home")).toBe(true);
    expect(isPathActive("/home", "/home/")).toBe(false);
  });
});
