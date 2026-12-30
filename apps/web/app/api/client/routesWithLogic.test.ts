/** @jest-environment node */

/*
  쿼리를 고르거나 본문을 손대는 BFF route — `routes.test.ts` 의 표에 못 넣는 것들.
  실제 `_proxy` 가 돌고, 막는 것은 네트워크(global.fetch) 하나다.
  BASE_URL 은 route 모듈이 불릴 때 읽으므로 값을 넣은 뒤에 불러온다.
*/

const BASE = "https://api.example.com";

type Handler = (req: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;
type FetchInit = RequestInit & { headers: Record<string, string> };

const NO_PARAMS = { params: Promise.resolve({}) };

function upstreamOk() {
  return new Response(JSON.stringify({ code: "GEN-000", status: 200 }), {
    status: 200,
    headers: { "content-type": "application/json", "set-cookie": "accessToken=new; Path=/; HttpOnly" },
  });
}

describe("가공하는 BFF route", () => {
  const originalFetch = global.fetch;
  const originalBase = process.env.NEXT_PUBLIC_BASE_URL;
  let fetchMock: jest.Mock;

  async function load(file: string): Promise<Record<string, Handler>> {
    return (await import(`@/app/api/client/${file}/route`)) as Record<string, Handler>;
  }
  const sentUrl = () => String(fetchMock.mock.calls[0][0]);
  const sentInit = () => fetchMock.mock.calls[0][1] as FetchInit;
  const get = (path: string, headers: Record<string, string> = {}) =>
    new Request(`http://localhost/api/client/${path}`, { headers });

  beforeAll(() => {
    process.env.NEXT_PUBLIC_BASE_URL = BASE;
  });
  beforeEach(() => {
    fetchMock = jest.fn().mockImplementation(async () => upstreamOk());
    global.fetch = fetchMock;
  });
  afterEach(() => {
    global.fetch = originalFetch;
  });
  afterAll(() => {
    process.env.NEXT_PUBLIC_BASE_URL = originalBase;
  });

  describe("GET user/media — 기록 목록", () => {
    it("쿼리가 없으면 경로만 부르고 쿠키를 넘긴다", async () => {
      const { GET } = await load("user/media");
      const res = await GET(get("user/media", { cookie: "accessToken=a" }), NO_PARAMS);
      expect(sentUrl()).toBe(`${BASE}/api/auth/user/media`);
      expect(sentInit().method).toBe("GET");
      expect(sentInit().headers.cookie).toBe("accessToken=a");
      expect(sentInit().body).toBeUndefined();
      expect(res.status).toBe(200);
      expect(res.headers.get("set-cookie")).toContain("accessToken=new");
    });

    it.each([
      // [들어온 쿼리, 백엔드로 가는 쿼리]
      ["page=2&size=20", "?page=2&size=20"],
      ["page=%202%20&size=", "?page=2"],
      ["month=2026-12", "?month=2026-12"],
      ["month=2026-13", ""],
      ["month=2026-00", ""],
      ["month=2026-1", ""],
      ["month=26-12", ""],
      ["title=%20%EC%83%9D%EC%9D%BC%20", "?title=%EC%83%9D%EC%9D%BC"],
      ["title=%20%20", ""],
      [`title=${"a".repeat(120)}`, `?title=${"a".repeat(100)}`],
      ["startDate=2026-12-01&endDate=2026-12-31", "?startDate=2026-12-01&endDate=2026-12-31"],
      ["startDate=2026-12-32&endDate=2026-12-31", "?endDate=2026-12-31"],
      ["startDate=2026-12-00", ""],
      ["startDate=2026/12/01&endDate=20261231", ""],
      // 달마다의 날 수는 보지 않는다 — 2월 31일은 그대로 넘어가고 백엔드가 판정한다.
      ["startDate=2026-02-31", "?startDate=2026-02-31"],
      // 모르는 키는 버린다. 순서는 page·size·month·title·startDate·endDate 로 고정이다.
      ["type=VIDEO&endDate=2026-12-31&title=a&month=2026-12&size=5&page=1", "?page=1&size=5&month=2026-12&title=a&endDate=2026-12-31"],
    ])("?%s → %s", async (incoming, outgoing) => {
      const { GET } = await load("user/media");
      await GET(get(`user/media?${incoming}`), NO_PARAMS);
      expect(sentUrl()).toBe(`${BASE}/api/auth/user/media${outgoing}`);
    });
  });

  describe("PATCH user/username — 이름 바꾸기", () => {
    const patch = (body: unknown, headers: Record<string, string> = {}) =>
      new Request("http://localhost/api/client/user/username", {
        method: "PATCH",
        headers,
        body: JSON.stringify(body),
      });

    it.each([[{}], [{ username: "" }], [{ username: "   " }]])("이름이 비면(%j) 서버로 보내지 않고 400 GEN-004", async (body) => {
      const { PATCH } = await load("user/username");
      const res = await PATCH(patch(body), NO_PARAMS);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ code: "GEN-004", status: 400, message: "Missing Request Parameter" });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("앞뒤 빈칸을 뗀 이름만 JSON 본문으로 보낸다 — 다른 키는 버리고 쿠키는 그대로", async () => {
      const { PATCH } = await load("user/username");
      const res = await PATCH(patch({ username: "  하루  ", role: "ADMIN" }, { cookie: "accessToken=a" }), NO_PARAMS);
      expect(sentUrl()).toBe(`${BASE}/api/auth/user/change/username`);
      expect(sentInit().method).toBe("PATCH");
      expect(sentInit().body).toBe('{"username":"하루"}');
      expect(sentInit().headers["Content-Type"]).toBe("application/json");
      expect(sentInit().headers.cookie).toBe("accessToken=a");
      expect(res.status).toBe(200);
      expect(res.headers.get("set-cookie")).toContain("accessToken=new");
    });

    it("남의 사이트가 시킨 요청은 서버로 가지 않는다", async () => {
      const { PATCH } = await load("user/username");
      const res = await PATCH(patch({ username: "하루" }, { "sec-fetch-site": "cross-site" }), NO_PARAMS);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ code: "CLIENT-005" });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("백엔드의 실패는 상태와 본문 그대로 돌려준다", async () => {
      fetchMock.mockResolvedValue(
        new Response(JSON.stringify({ code: "GEN-006", status: 400, message: "bad" }), {
          status: 400,
          headers: { "content-type": "application/json" },
        }),
      );
      const { PATCH } = await load("user/username");
      const res = await PATCH(patch({ username: "하루" }), NO_PARAMS);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ code: "GEN-006", status: 400, message: "bad" });
    });
  });

  describe("GET user/files/presigned-img — 그림 주소", () => {
    it.each(["", "?key=", "?key=%20%20"])("key 가 비면(%s) 서버로 보내지 않고 400 GEN-004", async (query) => {
      const { GET } = await load("user/files/presigned-img");
      const res = await GET(get(`user/files/presigned-img${query}`), NO_PARAMS);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ code: "GEN-004", status: 400, message: "Missing Request Parameter" });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("key 는 다듬어 인코딩해 넘기고 다른 쿼리는 버린다", async () => {
      const { GET } = await load("user/files/presigned-img");
      const res = await GET(
        get("user/files/presigned-img?key=%20frames/1/a%20b.png%20&other=1", { cookie: "accessToken=a" }),
        NO_PARAMS,
      );
      expect(sentUrl()).toBe(`${BASE}/api/auth/user/files/presigned-img?key=frames%2F1%2Fa+b.png`);
      expect(sentInit().method).toBe("GET");
      expect(sentInit().headers.cookie).toBe("accessToken=a");
      expect(res.status).toBe(200);
    });

    it("key 로는 다른 쿼리를 끼워 넣을 수 없다", async () => {
      const { GET } = await load("user/files/presigned-img");
      await GET(get(`user/files/presigned-img?key=${encodeURIComponent("a&admin=1#x")}`), NO_PARAMS);
      const sent = new URL(sentUrl());
      expect([...sent.searchParams.keys()]).toEqual(["key"]);
      expect(sent.searchParams.get("key")).toBe("a&admin=1#x");
      expect(sent.hash).toBe("");
    });
  });

  describe("GET booth/capture-runs/current — 부스의 활성 회차", () => {
    const headers = { cookie: "accessToken=a", "x-booth-token": "booth-token", "x-participant-token": "p" };

    it.each([
      ["", ""],
      ["?version=7", "?version=7"],
      // 빈 값도 「보냈다」로 본다 — 키가 있으면 넘긴다.
      ["?version=", "?version="],
      ["?other=1", ""],
      ["?version=7&other=1", "?version=7"],
      ["?version=a%26b", "?version=a%26b"],
    ])("%s → %s", async (incoming, outgoing) => {
      const { GET } = await load("booth/capture-runs/current");
      await GET(get(`booth/capture-runs/current${incoming}`, headers), NO_PARAMS);
      expect(sentUrl()).toBe(`${BASE}/api/booth/capture-runs/current${outgoing}`);
    });

    it("부스 토큰만 넘기고 쿠키는 넘기지도 돌려주지도 않는다", async () => {
      const { GET } = await load("booth/capture-runs/current");
      const res = await GET(get("booth/capture-runs/current", headers), NO_PARAMS);
      expect(sentInit().headers["x-booth-token"]).toBe("booth-token");
      expect(sentInit().headers.cookie).toBeUndefined();
      expect(sentInit().headers["x-participant-token"]).toBeUndefined();
      expect(res.headers.get("set-cookie")).toBeNull();
    });
  });

  describe("GET events/[eventId]/photos — 행사 사진 목록", () => {
    const ctx = (eventId: string) => ({ params: Promise.resolve({ eventId }) });

    it.each(["../x", "a/b", "", "x".repeat(65)])("잘못된 행사 ID %j 는 서버로 보내지 않는다", async (eventId) => {
      const { GET } = await load("events/[eventId]/photos");
      const res = await GET(get("events/x/photos"), ctx(eventId));
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: "CLIENT-006" });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it.each([
      ["", ""],
      ["?cursor=c1&limit=20", "?cursor=c1&limit=20"],
      // 허용한 일곱 개만, 정해진 순서로. 빈 값과 모르는 키는 버린다.
      [
        "?status=DONE&frameVersionId=3&channel=BOOTH&to=2026-12-31&from=2026-12-01&limit=5&cursor=c",
        "?cursor=c&limit=5&from=2026-12-01&to=2026-12-31&channel=BOOTH&frameVersionId=3&status=DONE",
      ],
      ["?cursor=&limit=&sort=asc&workspaceId=Ws2", ""],
      // 값은 다듬지 않고 인코딩만 한다.
      ["?cursor=%20a%26b%20", "?cursor=+a%26b+"],
    ])("%s → %s", async (incoming, outgoing) => {
      const { GET } = await load("events/[eventId]/photos");
      await GET(get(`events/Ev1/photos${incoming}`, { cookie: "accessToken=a" }), ctx("Ev1"));
      expect(sentUrl()).toBe(`${BASE}/api/auth/events/Ev1/photos${outgoing}`);
      expect(sentInit().headers.cookie).toBe("accessToken=a");
    });
  });

  describe("감사 기록 — cursor 만 넘긴다", () => {
    const cases: [string, string][] = [
      ["", ""],
      ["?cursor=abc", "?cursor=abc"],
      ["?cursor=%20abc%20", "?cursor=abc"],
      ["?cursor=%20%20", ""],
      ["?cursor=a%26b%3D1", "?cursor=a%26b%3D1"],
      [`?cursor=${"c".repeat(250)}`, `?cursor=${"c".repeat(200)}`],
      ["?limit=500&actor=1", ""],
    ];

    it.each(cases)("GET admin/audit-logs%s → %s", async (incoming, outgoing) => {
      const { GET } = await load("admin/audit-logs");
      await GET(get(`admin/audit-logs${incoming}`, { cookie: "accessToken=a" }), NO_PARAMS);
      expect(sentUrl()).toBe(`${BASE}/api/admin/audit-logs${outgoing}`);
      expect(sentInit().headers.cookie).toBe("accessToken=a");
    });

    it.each(cases)("GET workspaces/[workspaceId]/audit-logs%s → %s", async (incoming, outgoing) => {
      const { GET } = await load("workspaces/[workspaceId]/audit-logs");
      await GET(get(`workspaces/Ws1/audit-logs${incoming}`, { cookie: "accessToken=a" }), {
        params: Promise.resolve({ workspaceId: "Ws1" }),
      });
      expect(sentUrl()).toBe(`${BASE}/api/auth/workspaces/Ws1/audit-logs${outgoing}`);
      expect(sentInit().headers.cookie).toBe("accessToken=a");
    });

    it.each(["../x", "a/b", ""])("잘못된 공간 ID %j 는 서버로 보내지 않는다", async (workspaceId) => {
      const { GET } = await load("workspaces/[workspaceId]/audit-logs");
      const res = await GET(get("workspaces/x/audit-logs"), { params: Promise.resolve({ workspaceId }) });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: "CLIENT-006" });
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe("운영자 검색 — 검색어 하나만, 없어도 빈 값으로 넘긴다", () => {
    it.each([
      ["admin/events", "query", "/api/admin/events", 100],
      ["admin/workspaces", "query", "/api/admin/workspaces", 100],
      ["admin/users", "email", "/api/admin/users", 254],
    ] as const)("GET %s (%s)", async (file, key, backendPath, max) => {
      const { GET } = await load(file);
      const call = async (query: string) => {
        fetchMock.mockClear();
        await GET(get(`${file}${query}`, { cookie: "accessToken=a" }), NO_PARAMS);
        expect(sentInit().headers.cookie).toBe("accessToken=a");
        return sentUrl();
      };
      expect(await call("")).toBe(`${BASE}${backendPath}?${key}=`);
      expect(await call(`?${key}=%20%20`)).toBe(`${BASE}${backendPath}?${key}=`);
      expect(await call(`?${key}=%20a%40b.com%20&page=3`)).toBe(`${BASE}${backendPath}?${key}=a%40b.com`);
      expect(await call(`?${key}=a%26x%3D1`)).toBe(`${BASE}${backendPath}?${key}=a%26x%3D1`);
      expect(await call(`?${key}=${"z".repeat(max + 30)}`)).toBe(`${BASE}${backendPath}?${key}=${"z".repeat(max)}`);
    });
  });

  describe("user/frame-drafts — 초안 목록·만들기", () => {
    it.each([
      ["", ""],
      ["?frameId=new&workspaceId=Ws1", "?frameId=new&workspaceId=Ws1"],
      ["?workspaceId=Ws1&frameId=7&x=1", "?frameId=7&workspaceId=Ws1"],
    ])("GET %s → %s", async (incoming, outgoing) => {
      const { GET } = await load("user/frame-drafts");
      await GET(get(`user/frame-drafts${incoming}`), NO_PARAMS);
      expect(sentUrl()).toBe(`${BASE}/api/auth/user/frame-drafts${outgoing}`);
    });

    it.each(["../x", "a/b", ""])("GET workspaceId=%j 는 서버로 보내지 않는다", async (workspaceId) => {
      const { GET } = await load("user/frame-drafts");
      const res = await GET(get(`user/frame-drafts?workspaceId=${encodeURIComponent(workspaceId)}`), NO_PARAMS);
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: "CLIENT-006" });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("POST 는 본문과 쿠키를 그대로 넘기고 쿼리는 버린다", async () => {
      const { POST } = await load("user/frame-drafts");
      const res = await POST(
        new Request("http://localhost/api/client/user/frame-drafts?frameId=7", {
          method: "POST",
          headers: { cookie: "accessToken=a" },
          body: '{"frameId":null}',
        }),
        NO_PARAMS,
      );
      expect(sentUrl()).toBe(`${BASE}/api/auth/user/frame-drafts`);
      expect(sentInit().method).toBe("POST");
      expect(sentInit().body).toBe('{"frameId":null}');
      expect(sentInit().headers.cookie).toBe("accessToken=a");
      expect(res.status).toBe(200);
    });
  });

  /*
    세션을 만들고 끝내는 route. 로직은 `_proxy` 에 있지만 여기서 틀어지면 로그인이 통째로 깨지므로
    쿠키가 실제로 어떻게 오가는지를 route 단위로 한 번 더 본다.
  */
  describe("세션 route 의 쿠키", () => {
    const backendCookies = () => {
      const headers = new Headers({ "content-type": "application/json" });
      headers.append("set-cookie", "accessToken=A1; Path=/; HttpOnly; Secure; SameSite=None");
      headers.append("set-cookie", "refreshToken=R1; Path=/; HttpOnly; Secure; SameSite=None");
      return new Response(JSON.stringify({ code: "GEN-000", status: 200 }), { status: 200, headers });
    };

    it("로그인은 낡은 인증 쿠키를 떼고 보내고, 새 쿠키 둘을 돌려준다", async () => {
      fetchMock.mockResolvedValue(backendCookies());
      const { POST } = await load("auth/login");
      const res = await POST(
        new Request("https://www.harucut.com/api/client/auth/login", {
          method: "POST",
          headers: { cookie: "accessToken=stale; refreshToken=old", "sec-fetch-site": "same-origin" },
          body: '{"email":"a@b.com","password":"pw"}',
        }),
        NO_PARAMS,
      );
      expect(sentUrl()).toBe(`${BASE}/api/harucut/login`);
      expect(sentInit().headers.cookie).toBeUndefined();
      expect(sentInit().body).toBe('{"email":"a@b.com","password":"pw"}');
      const cookies = res.headers.getSetCookie();
      expect(cookies).toHaveLength(2);
      expect(cookies[0]).toMatch(/^accessToken=A1;/);
      expect(cookies[1]).toMatch(/^refreshToken=R1;/);
    });

    it("로그인 실패(401)는 상태·본문 그대로이고 쿠키를 만들지 않는다", async () => {
      fetchMock.mockResolvedValue(
        new Response(JSON.stringify({ code: "AUTH-001", status: 401, message: "x" }), {
          status: 401,
          headers: { "content-type": "application/json" },
        }),
      );
      const { POST } = await load("auth/login");
      const res = await POST(
        new Request("http://localhost/api/client/auth/login", { method: "POST", body: "{}" }),
        NO_PARAMS,
      );
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ code: "AUTH-001", status: 401, message: "x" });
      expect(res.headers.getSetCookie()).toEqual([]);
    });

    it("재발급은 본문 없이 refreshToken 쿠키로만 부르고 새 쿠키를 돌려준다", async () => {
      fetchMock.mockResolvedValue(backendCookies());
      const { POST } = await load("reissue");
      const res = await POST(
        new Request("http://localhost/api/client/reissue", {
          method: "POST",
          headers: { cookie: "refreshToken=old" },
          body: '{"ignored":true}',
        }),
        NO_PARAMS,
      );
      expect(sentUrl()).toBe(`${BASE}/api/harucut/reissue`);
      expect(sentInit().body).toBeUndefined();
      expect(sentInit().headers["Content-Type"]).toBeUndefined();
      expect(sentInit().headers.cookie).toBe("refreshToken=old");
      expect(res.headers.getSetCookie()).toHaveLength(2);
    });

    it.each([
      ["logout", "/api/harucut/logout"],
      ["exit", "/api/harucut/exit"],
    ])("%s 는 DELETE 로 쿠키를 넘기고, 백엔드가 지운 쿠키를 그대로 돌려준다", async (file, backendPath) => {
      const headers = new Headers({ "content-type": "application/json" });
      headers.append("set-cookie", "accessToken=; Path=/; Max-Age=0");
      headers.append("set-cookie", "refreshToken=; Path=/; Max-Age=0");
      fetchMock.mockResolvedValue(new Response(JSON.stringify({ code: "GEN-000", status: 200 }), { status: 200, headers }));
      const { DELETE } = await load(file);
      const res = await DELETE(
        new Request(`http://localhost/api/client/${file}`, {
          method: "DELETE",
          headers: { cookie: "accessToken=a; refreshToken=r" },
        }),
        NO_PARAMS,
      );
      expect(sentUrl()).toBe(`${BASE}${backendPath}`);
      expect(sentInit().method).toBe("DELETE");
      expect(sentInit().headers.cookie).toBe("accessToken=a; refreshToken=r");
      const cookies = res.headers.getSetCookie();
      expect(cookies).toHaveLength(2);
      expect(cookies.every((cookie) => cookie.includes("Max-Age=0"))).toBe(true);
    });

    it("백엔드에 닿지 못하면 502 CLIENT-003 이고 쿠키를 건드리지 않는다", async () => {
      fetchMock.mockRejectedValue(new Error("ECONNREFUSED"));
      const { DELETE } = await load("logout");
      const res = await DELETE(
        new Request("http://localhost/api/client/logout", { method: "DELETE", headers: { cookie: "accessToken=a" } }),
        NO_PARAMS,
      );
      expect(res.status).toBe(502);
      expect(await res.json()).toMatchObject({ code: "CLIENT-003" });
      expect(res.headers.getSetCookie()).toEqual([]);
    });
  });
});
