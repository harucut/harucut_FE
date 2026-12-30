/** @jest-environment node */

import fs from "node:fs";
import path from "node:path";

import { getApiErrorMessageByCode } from "@harucut/shared";

import {
  buildResponse,
  forward,
  proxyJson,
  proxyRoute,
  validateEventSlug,
  validatePublicId,
  validateResourceId,
} from "@/app/api/client/_proxy";

test.each([200, 401, 503])("인증을 포함한 BFF 응답 %s를 캐시하지 않는다", (status) => {
  const response = buildResponse({ ok: status === 200, status, body: "{}", contentType: "application/json", setCookies: [] });
  expect(response.headers.get("cache-control")).toBe("private, no-store");
});

test.each(["../2", "1/2", "%2e%2e", "", "-1", "0", "1.5", "NaN", "9223372036854775808"])("부적절한 리소스 ID %s는 서버로 보내지 않는다", async (id) => {
  const response = validateResourceId(id)!;
  expect(response.status).toBe(400);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toMatchObject({ code: "CLIENT-006" });
});
test("유효한 ID는 정밀도 손실 없이 통과한다", () => {
  expect(validateResourceId("1")).toBeNull();
  expect(validateResourceId("9223372036854775807")).toBeNull();
});

// 자산 public id(As8kLm2Pq9Xz 모양). 경로를 바꾸는 문자는 백엔드에 닿기 전에 막는다.
test.each(["../x", "a/b", "%2e%2e", "", "a b", "x".repeat(65)])("부적절한 공개 ID %s는 서버로 보내지 않는다", async (id) => {
  const response = validatePublicId(id)!;
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ code: "CLIENT-006" });
});
test("유효한 공개 ID는 통과한다", () => {
  expect(validatePublicId("As8kLm2Pq9Xz")).toBeNull();
  expect(validatePublicId("a_b-C")).toBeNull();
});

describe("백엔드를 기다리는 상한", () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });
  /** signal 이 끊길 때까지 답하지 않는 백엔드. */
  function silentBackend() {
    const signals: AbortSignal[] = [];
    global.fetch = jest.fn((_url: string, init: RequestInit) => {
      signals.push(init.signal!);
      return new Promise((_, reject) => {
        if (init.signal!.aborted) reject(init.signal!.reason);
        init.signal!.addEventListener("abort", () => reject(init.signal!.reason));
      });
    }) as unknown as typeof fetch;
    return signals;
  }

  it.each(["GET", "POST"] as const)("%s 가 상한을 넘기면 502 CLIENT-003 으로 답한다", async (method) => {
    const timeout = new AbortController();
    jest.spyOn(AbortSignal, "timeout").mockReturnValue(timeout.signal);
    silentBackend();
    const pending = forward(new Request("http://localhost:3000/api/client/x", { method }), { method, url: "https://api.example.com/x" });
    timeout.abort(new DOMException("timed out", "TimeoutError"));
    const result = await pending;
    expect(result.status).toBe(502);
    expect(JSON.parse(result.body)).toMatchObject({ code: "CLIENT-003" });
  });

  it("화면을 떠난 조회는 백엔드에서도 끊고, 바꾸는 요청은 끊지 않는다", async () => {
    for (const method of ["GET", "POST"] as const) {
      const timeout = new AbortController();
      jest.spyOn(AbortSignal, "timeout").mockReturnValue(timeout.signal);
      const signals = silentBackend();
      const left = new AbortController();
      const pending = forward(
        new Request("http://localhost:3000/api/client/x", { method, signal: left.signal }),
        { method, url: "https://api.example.com/x" },
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
      left.abort();
      expect(signals[0].aborted).toBe(method === "GET");
      timeout.abort();
      await pending;
    }
  });
});

describe("client proxy forward", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it("returns a JSON config error when the upstream URL is invalid", async () => {
    const req = new Request("http://localhost:3000/api/client/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "test@example.com" }),
    });

    const result = await forward(req, {
      method: "POST",
      url: "undefined/api/harucut/login",
    });

    expect(result).toMatchObject({
      ok: false,
      status: 500,
      contentType: "application/json; charset=utf-8",
      setCookies: [],
    });
    expect(JSON.parse(result.body)).toEqual({
      code: "CLIENT-002",
      status: 500,
      message: "NEXT_PUBLIC_BASE_URL is not set or invalid.",
      data: null,
    });
  });

  it("strips accessToken/refreshToken cookies when stripAuthCookies is set", async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    global.fetch = fetchMock;

    const req = new Request("http://localhost:3000/api/client/auth/login", {
      method: "POST",
      headers: {
        cookie: "accessToken=stale; guestTrial=1; refreshToken=old",
      },
      body: JSON.stringify({ email: "test@example.com" }),
    });

    await forward(req, {
      method: "POST",
      url: "https://api.harucut.com/api/harucut/login",
      stripAuthCookies: true,
    });

    const forwardedCookie = (
      fetchMock.mock.calls[0][1].headers as Record<string, string>
    ).cookie;
    // 인증 토큰만 제거되고 게스트 쿠키는 유지되어야 한다
    expect(forwardedCookie).toBe("guestTrial=1");
  });

  it("forwards all cookies when stripAuthCookies is not set", async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    global.fetch = fetchMock;

    const req = new Request("http://localhost:3000/api/client/user-info", {
      method: "GET",
      headers: { cookie: "accessToken=valid; refreshToken=ok" },
    });

    await forward(req, {
      method: "GET",
      url: "https://api.harucut.com/api/auth/user/info",
      forwardBody: false,
    });

    const forwardedCookie = (
      fetchMock.mock.calls[0][1].headers as Record<string, string>
    ).cookie;
    expect(forwardedCookie).toBe("accessToken=valid; refreshToken=ok");
  });

  it("returns a JSON upstream error when fetch throws", async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error("connect ECONNREFUSED"));

    const req = new Request("http://localhost:3000/api/client/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "test@example.com" }),
    });

    const result = await forward(req, {
      method: "POST",
      url: "https://api.harucut.com/api/harucut/login",
    });

    expect(result).toMatchObject({
      ok: false,
      status: 502,
      contentType: "application/json; charset=utf-8",
      setCookies: [],
    });
    expect(JSON.parse(result.body)).toEqual({
      code: "CLIENT-003",
      status: 502,
      message: "Failed to reach backend server.",
      data: null,
    });
  });

  // 프록시가 만든 코드가 문구표에 없으면 화면은 원인과 무관한 폴백을 띄운다 — 로그인 화면이라면
  // 백엔드가 죽은 것을 "이메일 또는 비밀번호가 올바르지 않아요" 라고 말한다. 코드만 바꾸고
  // packages/shared/src/api-error-messages.ts 를 안 고치는 회귀를 여기서 잡는다.
  it("only invents codes that the shared message table can translate", async () => {
    const newRequest = () =>
      new Request("http://localhost:3000/api/client/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: "test@example.com" }),
      });

    const misconfigured = await forward(newRequest(), {
      method: "POST",
      url: "undefined/api/harucut/login",
    });

    global.fetch = jest.fn().mockRejectedValue(new Error("connect ECONNREFUSED"));
    const unreachable = await forward(newRequest(), {
      method: "POST",
      url: "https://api.harucut.com/api/harucut/login",
    });

    const crossSite = await forward(
      new Request("http://localhost:3000/api/client/auth/login", {
        method: "POST",
        headers: { "sec-fetch-site": "cross-site" },
        body: JSON.stringify({ email: "test@example.com" }),
      }),
      { method: "POST", url: "https://api.harucut.com/api/harucut/login" },
    );

    const invalidId = { body: await validatePublicId("../x")!.text() };

    for (const result of [misconfigured, unreachable, crossSite, invalidId]) {
      const { code } = JSON.parse(result.body) as { code: string };
      // 한글이 섞인 문구여야 한다 — null 이면 폴백으로 떨어지고, 영문이면 화면에 영어가 나간다.
      expect(getApiErrorMessageByCode(code)).toEqual(expect.stringMatching(/[가-힣]/));
    }
  });
  it.each([204, 205, 304])(
    "본문 없는 %i 응답과 쿠키를 그대로 전달한다",
    async (status) => {
      global.fetch = jest.fn().mockResolvedValue(
        new Response(null, {
          status,
          headers: { "set-cookie": "accessToken=renewed; Path=/; HttpOnly" },
        }),
      );
      const response = await proxyJson(
        new Request("https://harucut.com/api/client/logout"),
        {
          method: "DELETE",
          url: "https://api.harucut.com/api/auth/logout",
        },
      );
      expect(response.status).toBe(status);
      expect(response.body).toBeNull();
      expect(response.headers.get("set-cookie")).toContain("accessToken=renewed");
    },
  );

  it("본문 수신이 끊겨도 502 오류 봉투와 갱신 쿠키를 반환한다", async () => {
    const upstream = new Response("partial", {
      headers: { "set-cookie": "refreshToken=renewed; Path=/; HttpOnly" },
    });
    jest.spyOn(upstream, "text").mockRejectedValue(new TypeError("terminated"));
    global.fetch = jest.fn().mockResolvedValue(upstream);
    const response = await proxyJson(
      new Request("https://harucut.com/api/client/reissue"),
      {
        method: "POST",
        url: "https://api.harucut.com/api/auth/reissue",
        forwardBody: false,
      },
    );
    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toMatchObject({
      code: "CLIENT-003",
      status: 502,
    });
    expect(response.headers.get("set-cookie")).toContain("refreshToken=renewed");
  });
});

// 프록시는 쿠키를 싣고 Content-Type 을 JSON 으로 고쳐 보내서, 남의 사이트의 text/plain 폼도
// 사전 요청 없이 로그인까지 닿는다(로그인 CSRF). 우리 화면의 요청은 그대로 지나가야 한다.
describe("client proxy cross-site guard", () => {
  const originalFetch = global.fetch;
  const LOGIN = {
    method: "POST",
    url: "https://api.harucut.com/api/harucut/login",
    stripAuthCookies: true,
  } as const;

  let fetchMock: jest.Mock;
  beforeEach(() => {
    fetchMock = jest.fn().mockResolvedValue(
      new Response(JSON.stringify({ code: "GEN-000" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    global.fetch = fetchMock;
  });
  afterEach(() => {
    global.fetch = originalFetch;
  });

  const loginRequest = (
    headers: Record<string, string>,
    url = "https://harucut.com/api/client/auth/login",
  ) =>
    new Request(url, {
      method: "POST",
      headers: { "content-type": "text/plain", ...headers },
      body: '{"email":"attacker@example.com","password":"x"}',
    });

  it("다른 사이트의 POST 는 백엔드로 보내지 않고 403 CLIENT-005 로 막는다", async () => {
    const result = await forward(
      loginRequest({ "sec-fetch-site": "cross-site", origin: "https://evil.example" }),
      LOGIN,
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result).toMatchObject({ ok: false, status: 403, setCookies: [] });
    expect(JSON.parse(result.body)).toEqual({
      code: "CLIENT-005",
      status: 403,
      message: "Cross-site request blocked.",
      data: null,
    });
  });

  // 구형 브라우저·https 가 아닌 주소에는 Sec-Fetch-Site 가 없다. "null" 은 샌드박스 iframe 이 보낸다.
  it.each(["https://evil.example", "null"])(
    "Sec-Fetch-Site 가 없으면 Origin(%s)이 다를 때 막는다",
    async (origin) => {
      const result = await forward(loginRequest({ origin }), LOGIN);

      expect(fetchMock).not.toHaveBeenCalled();
      expect(result.status).toBe(403);
    },
  );

  // 하위 도메인도 남이다 — 우리 화면은 늘 상대 경로로 부르니 same-site 로 올 정당한 요청이 없다.
  it("Sec-Fetch-Site 가 same-site 여도 막는다", async () => {
    const result = await forward(
      loginRequest({ "sec-fetch-site": "same-site", origin: "https://api.harucut.com" }),
      LOGIN,
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.status).toBe(403);
    expect(JSON.parse(result.body)).toMatchObject({ code: "CLIENT-005" });
  });

  it.each(["same-origin", "none"])(
    "Sec-Fetch-Site 가 %s 면 그대로 보낸다",
    async (site) => {
      const result = await forward(
        loginRequest({ "sec-fetch-site": site, origin: "https://harucut.com" }),
        LOGIN,
      );

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0][1]).toMatchObject({
        method: "POST",
        body: '{"email":"attacker@example.com","password":"x"}',
      });
      expect(result.status).toBe(200);
    },
  );

  it("Sec-Fetch-Site 가 없어도 같은 출처의 Origin 이면 보낸다", async () => {
    await forward(loginRequest({ origin: "https://harucut.com" }), LOGIN);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  // 자체 호스팅 Next 의 route 는 req.url 이 Host 와 무관하게 localhost 다. 에뮬레이터가 띄운 개발 웹
  // (http://10.0.2.2:3000)은 https 가 아니라 Sec-Fetch-Site 도 없다 — req.url 과 맞대면 전부 막힌다.
  it("Origin 은 req.url 이 아니라 브라우저가 부른 주소(Host)와 맞춘다", async () => {
    await forward(
      loginRequest(
        { origin: "http://10.0.2.2:3000", host: "10.0.2.2:3000" },
        "http://localhost:3000/api/client/auth/login",
      ),
      LOGIN,
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("GET 은 다른 사이트에서 와도 보낸다", async () => {
    await forward(
      new Request("https://harucut.com/api/client/terms", {
        headers: { "sec-fetch-site": "cross-site", origin: "https://evil.example" },
      }),
      { method: "GET", url: "https://api.harucut.com/api/terms", forwardBody: false },
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("행사 경로의 자격 전달(eventCredential)", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  function upstream() {
    return jest.fn().mockResolvedValue(
      new Response(JSON.stringify({ code: "GEN-000" }), {
        status: 200,
        headers: { "content-type": "application/json", "set-cookie": "accessToken=from-backend; Path=/" },
      }),
    );
  }

  function sentHeaders(fetchMock: jest.Mock) {
    return fetchMock.mock.calls[0][1].headers as Record<string, string>;
  }

  // F48·O34 — 만료된 회원 쿠키가 참가 요청을 401 로 만들거나, 회원 자격이 참가자 자격을 대신하면 안 된다.
  it.each([
    ["participant", "x-participant-token", "p-token"],
    ["booth", "x-booth-token", "b-token"],
    ["result", "authorization", "Bearer r-token"],
  ] as const)("%s 자격은 쿠키를 하나도 넘기지 않고 %s 헤더만 넘긴다", async (credential, header, value) => {
    const fetchMock = upstream();
    global.fetch = fetchMock;
    const req = new Request("http://localhost:3000/api/client/participant/session", {
      method: "GET",
      headers: {
        cookie: "accessToken=member; refreshToken=member; guestTrial=1",
        [header]: value,
        "x-participant-token": header === "x-participant-token" ? value : "should-not-forward",
      },
    });

    await forward(req, { method: "GET", url: "https://api.harucut.com/api/x", eventCredential: credential });

    const headers = sentHeaders(fetchMock);
    expect(headers.cookie).toBeUndefined();
    expect(headers[header]).toBe(value);
    for (const other of ["x-participant-token", "x-booth-token", "authorization"]) {
      if (other !== header) expect(headers[other]).toBeUndefined();
    }
  });

  it("공개 행사 경로(none)는 쿠키도 자격 헤더도 넘기지 않는다", async () => {
    const fetchMock = upstream();
    global.fetch = fetchMock;
    const req = new Request("http://localhost:3000/api/client/public/events/wedding", {
      headers: { cookie: "accessToken=member", authorization: "Bearer member-jwt" },
    });

    await forward(req, { method: "GET", url: "https://api.harucut.com/api/public/events/wedding", eventCredential: "none" });

    const headers = sentHeaders(fetchMock);
    expect(headers.cookie).toBeUndefined();
    expect(headers.authorization).toBeUndefined();
  });

  /*
    세션 발급 빈도 제한(분당 30)은 IP 기준이다. 넘기지 않으면 모든 참가자가 이 BFF 의 IP 하나를
    나눠 써서 행사 전체가 거기서 막힌다(백엔드 fork #16 「배포 전 확인」).
  */
  it("행사 경로는 엣지가 채운 참가자 IP 를 x-forwarded-for 로 넘긴다", async () => {
    const fetchMock = upstream();
    global.fetch = fetchMock;
    const req = new Request("http://localhost:3000/api/client/public/events/wedding/sessions", {
      method: "POST",
      headers: { "x-forwarded-for": "203.0.113.7, 10.0.0.1" },
      body: JSON.stringify({ channel: "BYOD" }),
    });

    await forward(req, { method: "POST", url: "https://api.harucut.com/api/public/events/wedding/sessions", eventCredential: "none" });

    // 맨 앞(방문자) 하나만 넘긴다 — 여럿을 이어 붙인 값을 통째로 넘기면 백엔드가 무엇을 고를지 모른다.
    expect(sentHeaders(fetchMock)["x-forwarded-for"]).toBe("203.0.113.7");
  });

  // 백엔드의 IP 빈도 제한이 참가자가 아니라 BFF 출구 IP 로 묶이던 문제. 비밀이 맞을 때만 백엔드가 이 값을 믿는다.
  it("BFF 비밀이 있으면 사용자 IP 를 전용 헤더로 넘기고, 브라우저가 보낸 같은 이름은 옮기지 않는다", async () => {
    process.env.BFF_SHARED_SECRET = "server-only";
    try {
      const fetchMock = jest.fn(async () => new Response("{}", { status: 200 }));
      global.fetch = fetchMock as unknown as typeof fetch;
      const req = new Request("http://localhost/api/client/login", {
        method: "POST",
        headers: {
          "x-forwarded-for": "203.0.113.7, 10.0.0.1",
          "x-harucut-client-ip": "198.51.100.9",
          "x-harucut-bff-secret": "forged",
        },
        body: "{}",
      });
      await forward(req, { method: "POST", url: "http://backend.test/api/harucut/login" });

      const headers = sentHeaders(fetchMock);
      expect(headers["x-harucut-bff-secret"]).toBe("server-only");
      expect(headers["x-harucut-client-ip"]).toBe("203.0.113.7");
    } finally {
      delete process.env.BFF_SHARED_SECRET;
    }
  });

  it("BFF 비밀이 없으면 전용 헤더를 싣지 않는다", async () => {
    delete process.env.BFF_SHARED_SECRET;
    const fetchMock = jest.fn(async () => new Response("{}", { status: 200 }));
    global.fetch = fetchMock as unknown as typeof fetch;
    const req = new Request("http://localhost/api/client/login", {
      method: "POST",
      headers: { "x-forwarded-for": "203.0.113.7", "x-harucut-bff-secret": "forged" },
      body: "{}",
    });
    await forward(req, { method: "POST", url: "http://backend.test/api/harucut/login" });

    expect(sentHeaders(fetchMock)["x-harucut-bff-secret"]).toBeUndefined();
    expect(sentHeaders(fetchMock)["x-harucut-client-ip"]).toBeUndefined();
  });

  // BFF 비밀·쿠키를 실은 요청이 3xx 를 따라 다른 곳으로 가면 그 헤더가 그대로 간다(2026-11-30 보안 점검).
  it("백엔드 요청은 리다이렉트를 따라가지 않는다", async () => {
    const fetchMock = upstream();
    global.fetch = fetchMock;
    await forward(new Request("http://localhost:3000/x"), { method: "GET", url: "https://api.harucut.com/api/x" });
    expect(fetchMock.mock.calls[0][1].redirect).toBe("error");
  });

  // 성공 응답에서만 쿠키를 버리고, 본문 수신이 끊긴 502 에서는 백엔드 쿠키를 그대로 넘기던 구멍(2026-11-30 보안 점검).
  it("본문 수신이 끊긴 502 에서도 행사 경로는 백엔드 쿠키를 넘기지 않는다", async () => {
    const response = new Response("partial", { headers: { "set-cookie": "accessToken=from-backend; Path=/" } });
    jest.spyOn(response, "text").mockRejectedValue(new TypeError("terminated"));
    global.fetch = jest.fn().mockResolvedValue(response);
    const result = await proxyJson(new Request("https://harucut.com/api/client/participant/session"), {
      method: "GET",
      url: "https://api.harucut.com/api/participant/session",
      eventCredential: "participant",
    });
    expect(result.status).toBe(502);
    expect(result.headers.get("set-cookie")).toBeNull();
  });

  // 어느 헤더에서 IP 를 고르는지는 lib/server/clientIp.test.ts 가 본다. 여기서는 싣는 자리만.
  it("참가자 IP 를 모르면 x-forwarded-for 를 싣지 않는다", async () => {
    const fetchMock = upstream();
    global.fetch = fetchMock;
    await forward(new Request("http://localhost:3000/x"), {
      method: "GET",
      url: "https://api.harucut.com/api/public/events/wedding",
      eventCredential: "none",
    });

    expect(sentHeaders(fetchMock)["x-forwarded-for"]).toBeUndefined();
  });

  it("백엔드가 심으려는 쿠키를 브라우저로 돌려주지 않는다", async () => {
    global.fetch = upstream();
    const req = new Request("http://localhost:3000/api/client/participant/session");
    const res = await proxyJson(req, { method: "GET", url: "https://api.harucut.com/api/x", eventCredential: "participant" });
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("결과 응답에는 no-referrer 와 no-store 를 붙인다", async () => {
    global.fetch = upstream();
    const req = new Request("http://localhost:3000/api/client/public/results", {
      headers: { authorization: "Bearer r-token" },
    });
    const res = await proxyJson(req, { method: "GET", url: "https://api.harucut.com/api/public/results", eventCredential: "result" });
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });
});

describe("행사 slug 검사", () => {
  it.each(["wedding-1027", "abc"])("slug %s 는 통과한다", (slug) => {
    expect(validateEventSlug(slug)).toBeNull();
  });
  it.each(["ab", "Wedding", "a_b", "x".repeat(41)])("slug %s 는 막는다", (slug) => {
    expect(validateEventSlug(slug)?.status).toBe(400);
  });
});

describe("proxyRoute — 가공 없는 route 한 줄", () => {
  const originalFetch = global.fetch;
  const originalBase = process.env.NEXT_PUBLIC_BASE_URL;
  let fetchMock: jest.Mock;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_BASE_URL = "https://api.harucut.test";
    fetchMock = jest.fn(async () => new Response("{}", { status: 200 }));
    global.fetch = fetchMock as unknown as typeof fetch;
  });
  afterEach(() => {
    global.fetch = originalFetch;
    process.env.NEXT_PUBLIC_BASE_URL = originalBase;
  });

  const context = (params: Record<string, string>) => ({ params: Promise.resolve(params) });
  const post = () => new Request("http://localhost:3000/x?cursor=1", { method: "POST", body: "{}" });

  it("경로의 [이름] 을 같은 이름의 파라미터로 채워 보낸다 — 쿼리는 넘기지 않는다", async () => {
    const POST = proxyRoute("POST", "/api/auth/events/[eventId]/photos/[photoId]/download");
    const res = await POST(post(), context({ eventId: "Ev_1", photoId: "42" }));

    expect(res.status).toBe(200);
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://api.harucut.test/api/auth/events/Ev_1/photos/42/download",
    );
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: "POST", body: "{}" });
  });

  // 파라미터마다 이름에 맞는 검증기를 쓴다: eventId 는 공개 ID, photoId 는 숫자 ID, slug 는 행사 slug.
  it.each([
    ["/api/auth/events/[eventId]/photos/[photoId]", { eventId: "../x", photoId: "42" }],
    ["/api/auth/events/[eventId]/photos/[photoId]", { eventId: "Ev_1", photoId: "abc" }],
    ["/api/public/events/[slug]", { slug: "Wedding" }],
    // 폴더에 없는 이름을 적으면 값이 없다 — "undefined" 를 경로에 끼워 보내지 않는다.
    ["/api/auth/events/[eventId]", {}],
  ])("%s 에 %j 는 백엔드로 보내지 않고 400 CLIENT-006", async (route, params) => {
    const res = await proxyRoute("GET", route)(new Request("http://localhost:3000/x"), context(params));

    expect(fetchMock).not.toHaveBeenCalled();
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "CLIENT-006" });
  });

  it("검증기가 없는 파라미터 이름으로는 만들 수 없다", () => {
    expect(() => proxyRoute("GET", "/api/auth/things/[thingId]")).toThrow("[thingId]");
  });

  it("옵션을 그대로 넘긴다", async () => {
    const POST = proxyRoute("POST", "/api/harucut/reissue", { forwardBody: false, stripAuthCookies: true });
    const req = new Request("http://localhost:3000/x", {
      method: "POST",
      headers: { cookie: "accessToken=a; guestTrial=1" },
      body: "{}",
    });
    await POST(req, context({}));

    expect(fetchMock.mock.calls[0][1].body).toBeUndefined();
    expect(fetchMock.mock.calls[0][1].headers.cookie).toBe("guestTrial=1");
  });

  /*
    route 파일은 메서드를 두 번 적고(`export const GET = proxyRoute("GET", …)`) 파라미터 이름을 폴더와 문자열에
    따로 적는다. 둘이 어긋나도 타입은 못 잡는다 — GET 으로 내보내고 DELETE 를 보내거나, 폴더에 없는 이름이라
    늘 400 이 되는 route 가 된다.
  */
  it("모든 route 파일에서 내보낸 이름·메서드, 폴더·경로의 파라미터 이름이 맞는다", () => {
    const apiDir = path.join(__dirname, "..");
    const files = fs
      .readdirSync(apiDir, { recursive: true, encoding: "utf8" })
      .filter((file) => path.basename(file) === "route.ts");
    const calls = files.flatMap((file) => {
      const source = fs.readFileSync(path.join(apiDir, file), "utf8");
      return [...source.matchAll(/export const (\w+) = proxyRoute\(\s*"(\w+)",\s*"([^"]+)"/g)].map(
        ([, exported, method, upstream]) => ({ file, exported, method, upstream }),
      );
    });

    expect(calls.length).toBeGreaterThan(100);
    for (const { file, exported, method, upstream } of calls) {
      expect({ file, method }).toEqual({ file, method: exported });
      const inFolder = [...file.matchAll(/\[(\w+)\]/g)].map((match) => match[1]);
      for (const [, name] of upstream.matchAll(/\[(\w+)\]/g)) {
        expect({ file, inFolder }).toEqual({ file, inFolder: expect.arrayContaining([name]) });
      }
    }
  });
});
