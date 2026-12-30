/** @jest-environment node */

import fs from "node:fs";
import path from "node:path";

/*
  가공 없이 넘기기만 하는 BFF route 전부를 한 표로 고정한다.

  표는 route 파일을 읽고 **글자로** 적은 것이다 — 소스에서 계산하지 않는다. route 의 백엔드 경로·메서드·자격이
  바뀌면 이 표가 깨진다. 실제 `_proxy` 가 돌고, 막는 것은 네트워크(global.fetch) 하나다.

  자격(kind):
   - cookie      : 들어온 쿠키를 그대로 넘긴다. 백엔드의 Set-Cookie 를 브라우저로 돌려준다.
   - strip       : accessToken·refreshToken 만 떼고 넘긴다(로그인·가입 등 비인증 경로).
   - none        : 쿠키도 자격 헤더도 넘기지 않는다. Set-Cookie 도 돌려주지 않는다.
   - participant : X-Participant-Token 하나만.
   - booth       : X-Booth-Token 하나만.
   - result      : Authorization 하나만. 응답에 Referrer-Policy: no-referrer.

  쿼리를 고르거나 본문을 손대는 route 는 `routesWithLogic.test.ts` 가 본다(아래 ELSEWHERE).
*/

type Kind = "cookie" | "strip" | "none" | "participant" | "booth" | "result";
type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
type Row = [file: string, method: Method, backendPath: string, kind: Kind, body?: "no-body"];

// 경로 파라미터의 표본 값. 아래 표의 기대 경로에 이 글자가 그대로 적혀 있다.
const PARAMS: Record<string, string> = {
  assetId: "As8kLm2Pq9Xz",
  captureRunId: "Cr7",
  contractId: "Ct5",
  deviceId: "Dv3",
  draftId: "Dr4",
  entitlementId: "En6",
  eventId: "Ev1",
  exportId: "Ex2",
  inquiryId: "Iq8",
  invitationId: "In9",
  projectId: "Pj2",
  userId: "Us7",
  workspaceId: "Ws1",
  frameId: "11",
  frameVersionId: "12",
  grantId: "13",
  jobId: "14",
  mediaId: "15",
  photoId: "16",
  versionNo: "17",
  slug: "spring-fair",
};

// prettier-ignore
const TABLE: Row[] = [
  ["auth/status", "GET", "/api/auth/status", "cookie"],
  ["client/admin/contracts/[contractId]/payment-verification", "POST", "/api/admin/contracts/Ct5/payment-verification", "cookie"],
  ["client/admin/contracts/[contractId]", "PATCH", "/api/admin/contracts/Ct5", "cookie"],
  ["client/admin/contracts", "GET", "/api/admin/contracts", "cookie"],
  ["client/admin/contracts", "POST", "/api/admin/contracts", "cookie"],
  ["client/admin/entitlements/[entitlementId]/allocations", "POST", "/api/admin/entitlements/En6/allocations", "cookie"],
  ["client/admin/entitlements/[entitlementId]/impact", "GET", "/api/admin/entitlements/En6/impact", "cookie"],
  ["client/admin/entitlements/[entitlementId]/revoke", "POST", "/api/admin/entitlements/En6/revoke", "cookie"],
  ["client/admin/entitlements/[entitlementId]", "PATCH", "/api/admin/entitlements/En6", "cookie"],
  ["client/admin/entitlements", "GET", "/api/admin/entitlements", "cookie"],
  ["client/admin/entitlements", "POST", "/api/admin/entitlements", "cookie"],
  ["client/admin/frame-versions/[frameVersionId]/restore", "POST", "/api/admin/frame-versions/12/restore", "cookie"],
  ["client/admin/frame-versions/[frameVersionId]/revoke", "POST", "/api/admin/frame-versions/12/revoke", "cookie"],
  ["client/admin/frames/[frameId]/versions", "GET", "/api/admin/frames/11/versions", "cookie"],
  ["client/admin/frames/[frameId]/versions", "POST", "/api/admin/frames/11/versions", "cookie"],
  ["client/admin/frames", "GET", "/api/admin/frames", "cookie"],
  ["client/admin/inquiries/[inquiryId]", "PATCH", "/api/admin/inquiries/Iq8", "cookie"],
  ["client/admin/inquiries", "GET", "/api/admin/inquiries", "cookie"],
  ["client/admin/users/[userId]/block", "POST", "/api/admin/users/Us7/block", "cookie"],
  ["client/admin/users/[userId]/unblock", "POST", "/api/admin/users/Us7/unblock", "cookie"],
  ["client/admin/workspaces/[workspaceId]/kind", "PATCH", "/api/admin/workspaces/Ws1/kind", "cookie"],
  ["client/assets/[assetId]/complete", "POST", "/api/auth/assets/As8kLm2Pq9Xz/complete", "cookie"],
  ["client/assets/[assetId]", "GET", "/api/auth/assets/As8kLm2Pq9Xz", "cookie"],
  ["client/assets/upload-intents", "POST", "/api/auth/assets/upload-intents", "cookie"],
  ["client/auth/email/code", "POST", "/api/email-auth/code", "strip"],
  ["client/auth/email/verification", "POST", "/api/email-auth/verification", "strip"],
  ["client/auth/login", "POST", "/api/harucut/login", "strip"],
  ["client/auth/oauth2/exchange", "POST", "/api/harucut/oauth2/exchange", "strip"],
  ["client/auth/password/change", "PATCH", "/api/harucut/change/password", "cookie"],
  ["client/auth/password/reset/code", "POST", "/api/harucut/reset/password/code", "strip"],
  ["client/auth/password/reset", "PATCH", "/api/harucut/reset/password", "strip"],
  ["client/auth/password/reset/verification", "POST", "/api/harucut/reset/password/verification", "strip"],
  ["client/auth/register", "POST", "/api/harucut/register", "strip"],
  ["client/auth/terms/consents/me", "GET", "/api/auth/terms/consents/me", "cookie"],
  ["client/auth/terms/consents", "POST", "/api/auth/terms/consents", "cookie"],
  ["client/booth-devices/[deviceId]/pairing-codes", "POST", "/api/auth/booth-devices/Dv3/pairing-codes", "cookie"],
  ["client/booth-devices/[deviceId]/revoke", "POST", "/api/auth/booth-devices/Dv3/revoke", "cookie"],
  ["client/booth/capture-runs/[captureRunId]/close", "POST", "/api/booth/capture-runs/Cr7/close", "booth"],
  ["client/booth/me", "GET", "/api/booth/me", "booth"],
  ["client/booth/participant-sessions", "POST", "/api/booth/participant-sessions", "booth"],
  ["client/devices", "POST", "/api/auth/devices", "cookie"],
  ["client/devices/unregister", "POST", "/api/auth/devices/unregister", "cookie"],
  ["client/events/[eventId]/booth-devices", "GET", "/api/auth/events/Ev1/booth-devices", "cookie"],
  ["client/events/[eventId]/booth-devices", "POST", "/api/auth/events/Ev1/booth-devices", "cookie"],
  ["client/events/[eventId]/clone", "POST", "/api/auth/events/Ev1/clone", "cookie"],
  ["client/events/[eventId]/close-capture", "POST", "/api/auth/events/Ev1/close-capture", "cookie"],
  ["client/events/[eventId]/effective-settings", "GET", "/api/auth/events/Ev1/effective-settings", "cookie"],
  ["client/events/[eventId]/exports/[exportId]/download", "POST", "/api/auth/events/Ev1/exports/Ex2/download", "cookie"],
  ["client/events/[eventId]/exports", "GET", "/api/auth/events/Ev1/exports", "cookie"],
  ["client/events/[eventId]/exports", "POST", "/api/auth/events/Ev1/exports", "cookie"],
  ["client/events/[eventId]/grants/[grantId]", "PATCH", "/api/auth/events/Ev1/grants/13", "cookie"],
  ["client/events/[eventId]/grants/[grantId]", "DELETE", "/api/auth/events/Ev1/grants/13", "cookie"],
  ["client/events/[eventId]/grants", "GET", "/api/auth/events/Ev1/grants", "cookie"],
  ["client/events/[eventId]/invitations/[invitationId]/revoke", "POST", "/api/auth/events/Ev1/invitations/In9/revoke", "cookie"],
  ["client/events/[eventId]/invitations", "GET", "/api/auth/events/Ev1/invitations", "cookie"],
  ["client/events/[eventId]/invitations", "POST", "/api/auth/events/Ev1/invitations", "cookie"],
  ["client/events/[eventId]/operators/[userId]", "PUT", "/api/auth/events/Ev1/operators/Us7", "cookie"],
  ["client/events/[eventId]/pause", "POST", "/api/auth/events/Ev1/pause", "cookie"],
  ["client/events/[eventId]/photos/[photoId]/download", "POST", "/api/auth/events/Ev1/photos/16/download", "cookie"],
  ["client/events/[eventId]/photos/[photoId]/result-access/revoke", "POST", "/api/auth/events/Ev1/photos/16/result-access/revoke", "cookie"],
  ["client/events/[eventId]/photos/[photoId]", "DELETE", "/api/auth/events/Ev1/photos/16", "cookie"],
  ["client/events/[eventId]/publish", "POST", "/api/auth/events/Ev1/publish", "cookie"],
  ["client/events/[eventId]/resume", "POST", "/api/auth/events/Ev1/resume", "cookie"],
  ["client/events/[eventId]", "GET", "/api/auth/events/Ev1", "cookie"],
  ["client/events/[eventId]", "PATCH", "/api/auth/events/Ev1", "cookie"],
  ["client/events/[eventId]/usage", "GET", "/api/auth/events/Ev1/usage", "cookie"],
  ["client/exit", "DELETE", "/api/harucut/exit", "cookie"],
  ["client/invitations/accept", "POST", "/api/auth/invitations/accept", "cookie"],
  ["client/invitations/preview", "POST", "/api/auth/invitations/preview", "cookie"],
  ["client/logout", "DELETE", "/api/harucut/logout", "cookie"],
  ["client/me/events", "GET", "/api/auth/me/events", "cookie"],
  ["client/participant/assets/[assetId]/complete", "POST", "/api/participant/assets/As8kLm2Pq9Xz/complete", "participant"],
  ["client/participant/compose-jobs/[jobId]/download", "POST", "/api/participant/compose-jobs/14/download", "participant"],
  ["client/participant/compose-jobs/[jobId]/result-access/revoke", "POST", "/api/participant/compose-jobs/14/result-access/revoke", "participant"],
  ["client/participant/compose-jobs/[jobId]/result-access", "POST", "/api/participant/compose-jobs/14/result-access", "participant"],
  ["client/participant/events/[eventId]/capture-runs", "POST", "/api/participant/events/Ev1/capture-runs", "participant"],
  ["client/participant/events/[eventId]/compose-jobs", "POST", "/api/participant/events/Ev1/compose-jobs", "participant"],
  ["client/participant/events/[eventId]/consents", "POST", "/api/participant/events/Ev1/consents", "participant"],
  ["client/participant/events/[eventId]/results", "GET", "/api/participant/events/Ev1/results", "participant"],
  ["client/participant/events/[eventId]/text-preview", "POST", "/api/participant/events/Ev1/text-preview", "participant"],
  ["client/participant/events/[eventId]/upload-intents", "POST", "/api/participant/events/Ev1/upload-intents", "participant"],
  ["client/participant/session", "GET", "/api/participant/session", "participant"],
  ["client/projects/[projectId]/exports/[exportId]/download", "POST", "/api/auth/projects/Pj2/exports/Ex2/download", "cookie"],
  ["client/projects/[projectId]/exports", "GET", "/api/auth/projects/Pj2/exports", "cookie"],
  ["client/projects/[projectId]/exports", "POST", "/api/auth/projects/Pj2/exports", "cookie"],
  ["client/projects/[projectId]/members/[userId]", "PUT", "/api/auth/projects/Pj2/members/Us7", "cookie"],
  ["client/projects/[projectId]/members/[userId]", "DELETE", "/api/auth/projects/Pj2/members/Us7", "cookie"],
  ["client/projects/[projectId]/members", "GET", "/api/auth/projects/Pj2/members", "cookie"],
  ["client/projects/[projectId]", "PATCH", "/api/auth/projects/Pj2", "cookie"],
  ["client/public/booth-pairings/redeem", "POST", "/api/public/booth-pairings/redeem", "none"],
  ["client/public/events/[slug]", "GET", "/api/public/events/spring-fair", "none"],
  ["client/public/events/[slug]/sessions", "POST", "/api/public/events/spring-fair/sessions", "none"],
  ["client/public/inquiries", "POST", "/api/public/inquiries", "none"],
  ["client/public/results/download", "POST", "/api/public/results/download", "result"],
  ["client/public/results", "GET", "/api/public/results", "result"],
  ["client/public/text-styles", "GET", "/api/public/text-styles", "none"],
  ["client/reactivate", "POST", "/api/harucut/reactivate", "cookie", "no-body"],
  ["client/reissue", "POST", "/api/harucut/reissue", "cookie", "no-body"],
  ["client/subscriptions", "GET", "/api/auth/subscriptions", "cookie"],
  ["client/subscriptions/store-purchases/restore", "POST", "/api/auth/subscriptions/store-purchases/restore", "cookie"],
  ["client/subscriptions/store-purchases", "POST", "/api/auth/subscriptions/store-purchases", "cookie"],
  ["client/terms", "GET", "/api/terms", "strip"],
  ["client/user-info", "GET", "/api/auth/user/info", "cookie"],
  ["client/user/change/profile-image", "PATCH", "/api/auth/user/change/profile-image", "cookie"],
  ["client/user/files/presigned-upload", "POST", "/api/auth/user/files/presigned-upload", "cookie"],
  ["client/user/frame-drafts/[draftId]", "GET", "/api/auth/user/frame-drafts/Dr4", "cookie"],
  ["client/user/frame-drafts/[draftId]", "PUT", "/api/auth/user/frame-drafts/Dr4", "cookie"],
  ["client/user/frame-drafts/[draftId]", "DELETE", "/api/auth/user/frame-drafts/Dr4", "cookie"],
  ["client/user/frame/[frameId]", "GET", "/api/auth/user/frame/11", "cookie"],
  ["client/user/frame/[frameId]", "PUT", "/api/auth/user/frame/11", "cookie"],
  ["client/user/frame/[frameId]", "DELETE", "/api/auth/user/frame/11", "cookie"],
  ["client/user/frame/[frameId]/versions/[versionNo]/restore", "POST", "/api/auth/user/frame/11/versions/17/restore", "cookie"],
  ["client/user/frame/[frameId]/versions/[versionNo]/revoke", "POST", "/api/auth/user/frame/11/versions/17/revoke", "cookie"],
  ["client/user/frame/[frameId]/versions", "GET", "/api/auth/user/frame/11/versions", "cookie"],
  ["client/user/frame/[frameId]/versions", "POST", "/api/auth/user/frame/11/versions", "cookie"],
  ["client/user/frame", "GET", "/api/auth/user/frame", "cookie"],
  ["client/user/frame", "POST", "/api/auth/user/frame", "cookie"],
  ["client/user/media/[mediaId]/display-name", "PATCH", "/api/auth/user/media/15/display-name", "cookie"],
  ["client/user/media/[mediaId]/download-url", "GET", "/api/auth/user/media/15/download-url", "cookie"],
  ["client/user/media/[mediaId]", "DELETE", "/api/auth/user/media/15", "cookie"],
  ["client/user/media/[mediaId]/share-link", "POST", "/api/auth/user/media/15/share-link", "cookie", "no-body"],
  ["client/user/media/compose/[jobId]", "GET", "/api/auth/user/media/compose/14", "cookie"],
  ["client/user/media/compose", "POST", "/api/auth/user/media/compose", "cookie"],
  ["client/user/subscription/usage", "GET", "/api/auth/user/subscription/usage", "cookie"],
  ["client/workspaces/[workspaceId]/brand-defaults", "GET", "/api/auth/workspaces/Ws1/brand-defaults", "cookie"],
  ["client/workspaces/[workspaceId]/brand-defaults", "PATCH", "/api/auth/workspaces/Ws1/brand-defaults", "cookie"],
  ["client/workspaces/[workspaceId]/events", "GET", "/api/auth/workspaces/Ws1/events", "cookie"],
  ["client/workspaces/[workspaceId]/events", "POST", "/api/auth/workspaces/Ws1/events", "cookie"],
  ["client/workspaces/[workspaceId]/exports/[exportId]/download", "POST", "/api/auth/workspaces/Ws1/exports/Ex2/download", "cookie"],
  ["client/workspaces/[workspaceId]/exports", "GET", "/api/auth/workspaces/Ws1/exports", "cookie"],
  ["client/workspaces/[workspaceId]/exports", "POST", "/api/auth/workspaces/Ws1/exports", "cookie"],
  ["client/workspaces/[workspaceId]/frame-versions", "GET", "/api/auth/workspaces/Ws1/frame-versions", "cookie"],
  ["client/workspaces/[workspaceId]/frames", "GET", "/api/auth/workspaces/Ws1/frames", "cookie"],
  ["client/workspaces/[workspaceId]/invitations/[invitationId]/revoke", "POST", "/api/auth/workspaces/Ws1/invitations/In9/revoke", "cookie"],
  ["client/workspaces/[workspaceId]/invitations", "GET", "/api/auth/workspaces/Ws1/invitations", "cookie"],
  ["client/workspaces/[workspaceId]/invitations", "POST", "/api/auth/workspaces/Ws1/invitations", "cookie"],
  ["client/workspaces/[workspaceId]/members/[userId]", "PATCH", "/api/auth/workspaces/Ws1/members/Us7", "cookie"],
  ["client/workspaces/[workspaceId]/members/[userId]", "DELETE", "/api/auth/workspaces/Ws1/members/Us7", "cookie"],
  ["client/workspaces/[workspaceId]/members", "GET", "/api/auth/workspaces/Ws1/members", "cookie"],
  ["client/workspaces/[workspaceId]/projects", "GET", "/api/auth/workspaces/Ws1/projects", "cookie"],
  ["client/workspaces/[workspaceId]/projects", "POST", "/api/auth/workspaces/Ws1/projects", "cookie"],
  ["client/workspaces", "GET", "/api/auth/workspaces", "cookie"],
  ["client/workspaces", "POST", "/api/auth/workspaces", "cookie"],
];

// 표 밖에서 보는 handler — 「파일 메서드」. 자기 시험 파일이 있다.
const ELSEWHERE = new Set([
  "auth/session GET", // app/api/auth/session/route.test.ts
  "client/user/frame-drafts GET", // user/frame-drafts/route.test.ts + routesWithLogic.test.ts
  "client/user/frame-drafts POST", // routesWithLogic.test.ts (아래 전부)
  "client/admin/audit-logs GET",
  "client/admin/events GET",
  "client/admin/users GET",
  "client/admin/workspaces GET",
  "client/booth/capture-runs/current GET",
  "client/events/[eventId]/photos GET",
  "client/user/files/presigned-img GET",
  "client/user/media GET",
  "client/user/username PATCH",
  "client/workspaces/[workspaceId]/audit-logs GET",
]);

const API_ROOT = path.join(__dirname, "..");
const METHODS: Method[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const BASE = "https://api.example.com";

type Handler = (req: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;

function loadRoute(file: string): Record<string, Handler> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require(path.join(API_ROOT, file, "route.ts")) as Record<string, Handler>;
}

function paramsOf(file: string): Record<string, string> {
  const names = [...file.matchAll(/\[([^\]]+)\]/g)].map((match) => match[1]);
  return Object.fromEntries(names.map((name) => [name, PARAMS[name]]));
}

function listRouteFiles(dir: string, found: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) listRouteFiles(full, found);
    else if (entry.name === "route.ts") found.push(path.relative(API_ROOT, path.dirname(full)));
  }
  return found;
}

const REQUEST_HEADERS = {
  cookie: "accessToken=a; guestTrial=1; refreshToken=r",
  "x-participant-token": "participant-token",
  "x-booth-token": "booth-token",
  authorization: "Bearer result-token",
  "content-type": "text/plain",
};

const EXPECTED_CREDENTIALS: Record<Kind, Record<string, string | undefined>> = {
  cookie: { cookie: "accessToken=a; guestTrial=1; refreshToken=r" },
  strip: { cookie: "guestTrial=1" },
  none: {},
  participant: { "x-participant-token": "participant-token" },
  booth: { "x-booth-token": "booth-token" },
  result: { authorization: "Bearer result-token" },
};

function upstreamOk() {
  return new Response(JSON.stringify({ code: "GEN-000", status: 200 }), {
    status: 200,
    headers: { "content-type": "application/json", "set-cookie": "accessToken=new; Path=/; HttpOnly" },
  });
}

describe("BFF route 표", () => {
  const originalFetch = global.fetch;
  const originalBase = process.env.NEXT_PUBLIC_BASE_URL;
  const originalSecret = process.env.BFF_SHARED_SECRET;

  beforeAll(() => {
    process.env.NEXT_PUBLIC_BASE_URL = BASE;
    delete process.env.BFF_SHARED_SECRET;
  });
  afterEach(() => {
    global.fetch = originalFetch;
  });
  afterAll(() => {
    process.env.NEXT_PUBLIC_BASE_URL = originalBase;
    if (originalSecret !== undefined) process.env.BFF_SHARED_SECRET = originalSecret;
  });

  it.each(TABLE)("%s %s → %s (%s)", async (...row: Row) => {
    // 칸 수가 다른 줄이 섞여 있다 — 인자를 하나씩 받으면 jest 가 남는 인자를 done 콜백으로 본다.
    const [file, method, backendPath, kind, body] = row;
    const fetchMock = jest.fn().mockResolvedValue(upstreamOk());
    global.fetch = fetchMock;
    const sendsBody = method !== "GET" && method !== "DELETE";

    const res = await loadRoute(file)[method](
      new Request(`http://localhost/api/${file}?leak=1`, {
        method,
        headers: REQUEST_HEADERS,
        body: sendsBody ? '{"a":1}' : undefined,
      }),
      { params: Promise.resolve(paramsOf(file)) },
    );

    // 어디로, 어떤 메서드로 — 들어온 쿼리는 넘기지 않는다.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit & { headers: Record<string, string> }];
    expect(url).toBe(`${BASE}${backendPath}`);
    expect(init.method).toBe(method);
    expect(init.redirect).toBe("error");
    expect(init.cache).toBe("no-store");

    // 본문: GET·DELETE 와 no-body 는 안 보낸다. 보낼 때는 JSON 으로 고쳐 보낸다.
    if (sendsBody && body !== "no-body") {
      expect(init.body).toBe('{"a":1}');
      expect(init.headers["Content-Type"]).toBe("application/json");
    } else {
      expect(init.body).toBeUndefined();
      expect(init.headers["Content-Type"]).toBeUndefined();
    }

    // 자격: 그 종류의 것 하나만 실린다.
    const credentials = {
      cookie: init.headers.cookie,
      "x-participant-token": init.headers["x-participant-token"],
      "x-booth-token": init.headers["x-booth-token"],
      authorization: init.headers.authorization,
    };
    expect(credentials).toEqual({
      cookie: undefined,
      "x-participant-token": undefined,
      "x-booth-token": undefined,
      authorization: undefined,
      ...EXPECTED_CREDENTIALS[kind],
    });

    // 응답: 상태·본문 그대로, 캐시 금지. 쿠키는 회원 경로만 돌려준다.
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ code: "GEN-000", status: 200 });
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const setCookie = res.headers.get("set-cookie");
    if (kind === "cookie" || kind === "strip") expect(setCookie).toContain("accessToken=new");
    else expect(setCookie).toBeNull();
    expect(res.headers.get("referrer-policy")).toBe(kind === "result" ? "no-referrer" : null);
  });

  // 경로 파라미터가 있는 route 는 값마다 — 경로를 바꾸는 글자는 백엔드에 닿기 전에 400 이다.
  const withParams = TABLE.flatMap(([file, method]) =>
    Object.keys(paramsOf(file)).map((name) => [file, method, name] as const),
  );
  it.each(withParams)("%s %s 는 잘못된 [%s] 를 서버로 보내지 않는다", async (file, method, name) => {
    const fetchMock = jest.fn();
    global.fetch = fetchMock;
    const res = await loadRoute(file)[method](
      new Request(`http://localhost/api/${file}`, { method }),
      { params: Promise.resolve({ ...paramsOf(file), [name]: "../x" }) },
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "CLIENT-006" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("남의 사이트가 시킨 상태 변경은 어느 route 에서도 서버로 가지 않는다", async () => {
    const fetchMock = jest.fn();
    global.fetch = fetchMock;
    const mutating = TABLE.filter(([, method]) => method !== "GET");
    for (const [file, method] of mutating) {
      const res = await loadRoute(file)[method](
        new Request(`http://localhost/api/${file}`, { method, headers: { "sec-fetch-site": "cross-site" } }),
        { params: Promise.resolve(paramsOf(file)) },
      );
      expect([file, method, res.status]).toEqual([file, method, 403]);
    }
    expect(mutating.length).toBeGreaterThan(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("route 파일의 모든 handler 가 표나 자기 시험에 있다", () => {
    const actual = listRouteFiles(API_ROOT)
      .flatMap((file) => {
        const mod = loadRoute(file);
        const exported = Object.keys(mod).filter((key) => typeof mod[key] === "function");
        // route 파일이 handler 가 아닌 함수를 내보내면 여기서 드러난다.
        expect([file, exported.filter((key) => !METHODS.includes(key as Method))]).toEqual([file, []]);
        return exported.map((method) => `${file} ${method}`);
      })
      .sort();
    const pinned = [...TABLE.map(([file, method]) => `${file} ${method}`), ...ELSEWHERE].sort();
    expect(new Set(pinned).size).toBe(pinned.length);
    expect(actual).toEqual(pinned);
  });

  it("표의 표본 파라미터는 route 폴더 이름과 맞는다", () => {
    for (const [file] of TABLE) {
      expect([file, Object.values(paramsOf(file)).includes(undefined as never)]).toEqual([file, false]);
    }
  });
});
