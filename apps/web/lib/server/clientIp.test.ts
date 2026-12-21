import { bffIdentityHeaders, clientIpFrom } from "@/lib/server/clientIp";

const h = (init: Record<string, string>) => new Headers(init);

describe("clientIpFrom", () => {
  it("x-real-ip 를 먼저 쓴다", () => {
    expect(clientIpFrom(h({ "x-real-ip": "198.51.100.2", "x-forwarded-for": "1.2.3.4" }))).toBe("198.51.100.2");
  });
  it("없으면 x-forwarded-for 의 맨 앞 하나", () => {
    expect(clientIpFrom(h({ "x-forwarded-for": " 203.0.113.7 , 10.0.0.1" }))).toBe("203.0.113.7");
  });
  it("IPv6 도 받는다", () => {
    expect(clientIpFrom(h({ "x-real-ip": "2001:db8::1" }))).toBe("2001:db8::1");
  });
  it("IP 모양이 아니면 버린다", () => {
    expect(clientIpFrom(h({ "x-real-ip": "evil", "x-forwarded-for": "1.2.3.4; drop" }))).toBeNull();
    expect(clientIpFrom(h({}))).toBeNull();
  });
});

describe("bffIdentityHeaders", () => {
  afterEach(() => {
    delete process.env.BFF_SHARED_SECRET;
  });

  it("비밀과 방문자 IP 가 둘 다 있을 때만 한 쌍을 싣는다", () => {
    process.env.BFF_SHARED_SECRET = "server-only";
    expect(bffIdentityHeaders(h({ "x-real-ip": "198.51.100.2" }))).toEqual({
      "x-harucut-bff-secret": "server-only",
      "x-harucut-client-ip": "198.51.100.2",
    });
    // IP 를 모르면 비밀도 싣지 않는다 — 백엔드는 접속 IP 로 판정한다.
    expect(bffIdentityHeaders(h({ "x-forwarded-for": "not-an-ip, 1.2.3.4" }))).toEqual({});
  });

  it("비밀이 없으면 비운다", () => {
    expect(bffIdentityHeaders(h({ "x-real-ip": "198.51.100.2" }))).toEqual({});
  });
});
