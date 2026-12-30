import http from "node:http";

// jest.setup.ts 가 켜 둔 상태를 그대로 본다.
describe("blockNetwork", () => {
  it("흉내 내지 않은 fetch 는 주소를 알려 주며 실패한다", async () => {
    await expect(fetch("https://example.com/a")).rejects.toThrow("https://example.com/a");
  });

  it("XMLHttpRequest 와 http 요청도 막는다", () => {
    const xhr = new XMLHttpRequest();
    xhr.open("GET", "https://example.com/b");
    expect(() => xhr.send()).toThrow("https://example.com/b");
    expect(() => http.get("http://example.com/c")).toThrow("http://example.com/c");
  });
});
