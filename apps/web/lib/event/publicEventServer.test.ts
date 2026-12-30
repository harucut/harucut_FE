/**
 * @jest-environment node
 *
 * 행사 첫 화면(/e/<slug>)의 서버 조회. 공개 정보만 받고, 못 받으면 null 이다 — 화면이 브라우저에서 다시 받는다.
 */
import { loadPublicEventOnServer } from "@/lib/event/publicEventServer";

const mockHeaders = jest.fn(async () => new Headers());
jest.mock("next/headers", () => ({ headers: () => mockHeaders() }));

const fetchMock = jest.fn();
const EVENT = { id: "Ev1", slug: "spring-fair", name: "봄 박람회" };
const ok = (data: unknown) => new Response(JSON.stringify({ code: "GEN-000", status: 200, data }), { status: 200 });

beforeEach(() => {
  process.env.NEXT_PUBLIC_BASE_URL = "https://api.example.test";
  delete process.env.BFF_SHARED_SECRET;
  fetchMock.mockReset();
  mockHeaders.mockClear();
  global.fetch = fetchMock as unknown as typeof fetch;
});

it("행사 주소로 백엔드 공개 조회를 부르고 data 를 돌려준다 — 캐시하지 않고 리다이렉트를 따라가지 않는다", async () => {
  fetchMock.mockResolvedValue(ok(EVENT));

  await expect(loadPublicEventOnServer("spring-fair")).resolves.toEqual(EVENT);

  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  expect(url).toBe("https://api.example.test/api/public/events/spring-fair");
  expect(init.cache).toBe("no-store");
  expect(init.redirect).toBe("error");
  expect(init.signal).toBeInstanceOf(AbortSignal);
  // 자격(쿠키·토큰)을 싣지 않는다. BFF 비밀이 없으면 요청 헤더를 읽지도 않는다.
  expect(init.headers).toEqual({});
  expect(mockHeaders).not.toHaveBeenCalled();
});

it("BFF 비밀이 있으면 비밀과 방문자 IP 를 함께 넘긴다", async () => {
  process.env.BFF_SHARED_SECRET = "s3cret";
  mockHeaders.mockResolvedValue(new Headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }));
  fetchMock.mockResolvedValue(ok(EVENT));

  await loadPublicEventOnServer("spring-fair");

  const [, init] = fetchMock.mock.calls[0] as [string, RequestInit & { headers: Record<string, string> }];
  expect(init.headers).toEqual({ "x-harucut-bff-secret": "s3cret", "x-harucut-client-ip": "203.0.113.7" });
});

// ADR-0007 slug 문법(소문자·숫자·하이픈 3~40자). 다른 모양은 백엔드에 묻지도 않는다.
it.each([
  ["두 글자", "ab"],
  ["41자", "a".repeat(41)],
  ["대문자", "Spring-Fair"],
  ["밑줄", "spring_fair"],
  ["경로를 벗어나는 글자", "../admin"],
  ["한글", "봄박람회"],
  ["빈 글자", ""],
])("slug 가 %s 이면 묻지 않고 null", async (_label, slug) => {
  await expect(loadPublicEventOnServer(slug)).resolves.toBeNull();
  expect(fetchMock).not.toHaveBeenCalled();
});

it.each([["세 글자", "abc"], ["40자", "a".repeat(40)], ["숫자와 하이픈", "2026-fair-1"]])("slug 가 %s 이면 묻는다", async (_label, slug) => {
  fetchMock.mockResolvedValue(ok(EVENT));
  await expect(loadPublicEventOnServer(slug)).resolves.toEqual(EVENT);
  expect(fetchMock.mock.calls[0][0]).toBe(`https://api.example.test/api/public/events/${slug}`);
});

it("백엔드 주소가 없으면 묻지 않고 null", async () => {
  delete process.env.NEXT_PUBLIC_BASE_URL;
  await expect(loadPublicEventOnServer("spring-fair")).resolves.toBeNull();
  expect(fetchMock).not.toHaveBeenCalled();
});

it.each([404, 410, 429, 500])("백엔드가 %s 로 답하면 null", async (status) => {
  fetchMock.mockResolvedValue(new Response(JSON.stringify({ code: "X", status }), { status }));
  await expect(loadPublicEventOnServer("spring-fair")).resolves.toBeNull();
});

it("data 가 없는 답은 null", async () => {
  fetchMock.mockResolvedValue(new Response(JSON.stringify({ code: "GEN-000", status: 200 }), { status: 200 }));
  await expect(loadPublicEventOnServer("spring-fair")).resolves.toBeNull();
});

it("못 닿았거나(시간 초과 포함) 본문이 JSON 이 아니면 던지지 않고 null", async () => {
  fetchMock.mockRejectedValueOnce(new DOMException("timeout", "TimeoutError"));
  await expect(loadPublicEventOnServer("spring-fair")).resolves.toBeNull();
  fetchMock.mockResolvedValueOnce(new Response("<html>bad gateway</html>", { status: 200 }));
  await expect(loadPublicEventOnServer("spring-fair")).resolves.toBeNull();
});
