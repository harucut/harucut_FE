/** @jest-environment node */

import { registerSessionExpiredHandler, registerTermsConsentRequiredHandler } from "@/lib/clientApi";
import { sendEventRequest } from "@/lib/event/eventTransport";

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("sendEventRequest — 행사 화면 전송", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    registerSessionExpiredHandler(null);
    registerTermsConsentRequiredHandler(null);
    jest.restoreAllMocks();
  });

  it("쿠키를 보내지 않고 참가자 자격 헤더 하나만 보낸다", async () => {
    const fetchMock = jest.fn(async () => json(200, { code: "GEN-000", data: { ok: 1 } }));
    global.fetch = fetchMock as unknown as typeof fetch;

    const data = await sendEventRequest("GET", "/api/client/participant/session", {
      credential: { kind: "participant", token: "p-token" },
      what: "참가 세션",
    });

    expect(data).toEqual({ ok: 1 });
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.credentials).toBe("omit");
    const headers = init.headers as Headers;
    expect(headers.get("X-Participant-Token")).toBe("p-token");
    expect(headers.get("Authorization")).toBeNull();
  });

  it("결과 토큰은 Authorization Bearer 로 보낸다", async () => {
    const fetchMock = jest.fn(async () => json(200, { code: "GEN-000", data: {} }));
    global.fetch = fetchMock as unknown as typeof fetch;

    await sendEventRequest("GET", "/api/client/public/results", {
      credential: { kind: "result", token: "r-token" },
    });

    const headers = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].headers as Headers;
    expect(headers.get("Authorization")).toBe("Bearer r-token");
  });

  // F48 — 참가자 세션 만료가 회원 refresh·전역 「로그인이 만료됐어요」로 이어지면 안 된다.
  it("401 에 회원 재발급·세션 만료·약관 처리를 부르지 않고 오류만 던진다", async () => {
    const onExpired = jest.fn();
    const onTerms = jest.fn();
    registerSessionExpiredHandler(onExpired);
    registerTermsConsentRequiredHandler(onTerms);
    const fetchMock = jest.fn(async () => json(401, { code: "PART-001", status: 401, message: "x" }));
    global.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      sendEventRequest("GET", "/api/client/participant/session", {
        credential: { kind: "participant", token: "expired" },
      }),
    ).rejects.toMatchObject({ status: 401, code: "PART-001" });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onExpired).not.toHaveBeenCalled();
    expect(onTerms).not.toHaveBeenCalled();
  });

  it("403 GEN-021 에 탈퇴요청 확인(/api/auth/status)을 하지 않는다", async () => {
    const fetchMock = jest.fn(async () => json(403, { code: "GEN-021", status: 403 }));
    global.fetch = fetchMock as unknown as typeof fetch;

    await expect(sendEventRequest("POST", "/api/client/booth/participant-sessions", {
      credential: { kind: "booth", token: "b" },
    })).rejects.toMatchObject({ code: "GEN-021" });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  // 그 코드에 문구가 붙어 있는지는 clientApi.test.ts 가 잠근다(같은 코드다).
  it("응답 없이 끊기면 CLIENT-004 로 바꾼다", async () => {
    global.fetch = jest.fn(async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;

    await expect(sendEventRequest("GET", "/api/client/public/events/abc")).rejects.toMatchObject({
      code: "CLIENT-004",
    });
  });

  it("취소는 그대로 던진다", async () => {
    global.fetch = jest.fn(async () => {
      throw new DOMException("Aborted", "AbortError");
    }) as unknown as typeof fetch;

    await expect(sendEventRequest("GET", "/api/client/public/events/abc")).rejects.toMatchObject({
      name: "AbortError",
    });
  });
});

// 3차 정리(2026-12-25) — 실행된 적 없던 갈래를 지금 동작 그대로 묶는다.
describe("sendEventRequest — 본문과 응답의 모양", () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
    jest.useRealTimers();
  });
  const init = (mock: jest.Mock) => (mock.mock.calls[0] as unknown as [string, RequestInit])[1];

  it("본문이 있으면 JSON 으로 싣고 Content-Type 을 붙인다", async () => {
    const fetchMock = jest.fn(async () => json(200, { code: "GEN-000", data: { id: 1 } }));
    global.fetch = fetchMock as unknown as typeof fetch;

    await expect(sendEventRequest("POST", "/api/client/participant/events/e1/consents", { body: { decisions: [] } })).resolves.toEqual({ id: 1 });

    expect(init(fetchMock).method).toBe("POST");
    expect(init(fetchMock).body).toBe('{"decisions":[]}');
    expect((init(fetchMock).headers as Headers).get("Content-Type")).toBe("application/json");
    expect(init(fetchMock).cache).toBe("no-store");
  });

  it("본문이 없으면 Content-Type 도 본문도 없고, 자격이 없으면 자격 헤더도 없다", async () => {
    const fetchMock = jest.fn(async () => json(200, { code: "GEN-000", data: {} }));
    global.fetch = fetchMock as unknown as typeof fetch;

    await sendEventRequest("POST", "/api/client/public/booth-pairings/redeem");

    expect(init(fetchMock).body).toBeUndefined();
    expect([...(init(fetchMock).headers as Headers).keys()]).toEqual([]);
  });

  // null 도 「본문 있음」이다 — undefined 일 때만 뺀다.
  it("본문이 null 이면 글자 null 을 싣는다", async () => {
    const fetchMock = jest.fn(async () => json(200, { code: "GEN-000" }));
    global.fetch = fetchMock as unknown as typeof fetch;
    await sendEventRequest("POST", "/x", { body: null });
    expect(init(fetchMock).body).toBe("null");
    expect((init(fetchMock).headers as Headers).get("Content-Type")).toBe("application/json");
  });

  it("빈 응답(성공)은 이름을 안 주면 undefined, 이름을 주면 던진다", async () => {
    global.fetch = jest.fn(async () => new Response(null, { status: 200 })) as unknown as typeof fetch;
    await expect(sendEventRequest("POST", "/x")).resolves.toBeUndefined();
    await expect(sendEventRequest("GET", "/x", { what: "참가 세션" })).rejects.toThrow("참가 세션");
  });

  it("data 가 없는 성공 봉투도 같다", async () => {
    global.fetch = jest.fn(async () => json(200, { code: "GEN-000", status: 200 })) as unknown as typeof fetch;
    await expect(sendEventRequest("POST", "/x")).resolves.toBeUndefined();
    await expect(sendEventRequest("GET", "/x", { what: "결과" })).rejects.toThrow("결과");
  });

  it("JSON 이 아닌 오류 응답은 글자를 data 로 싣고 code 없이 던진다", async () => {
    global.fetch = jest.fn(async () => new Response("<html>Bad Gateway</html>", { status: 502 })) as unknown as typeof fetch;
    await expect(sendEventRequest("GET", "/x")).rejects.toMatchObject({ status: 502, data: "<html>Bad Gateway</html>", code: undefined });
  });

  it("빈 오류 응답은 status 만 싣는다", async () => {
    global.fetch = jest.fn(async () => new Response(null, { status: 500 })) as unknown as typeof fetch;
    await expect(sendEventRequest("GET", "/x")).rejects.toMatchObject({ status: 500, data: null, code: undefined });
  });

  it("오류 봉투의 code·message 를 싣는다", async () => {
    global.fetch = jest.fn(async () => json(409, { code: "EVENT-012", status: 409, message: "닫힌 행사" })) as unknown as typeof fetch;
    await expect(sendEventRequest("GET", "/x")).rejects.toMatchObject({ status: 409, code: "EVENT-012", apiMessage: "닫힌 행사" });
  });

  it("응답이 제때 오지 않으면 끊고 CLIENT-004 로 알린다(호출부의 취소와 구별한다)", async () => {
    jest.useFakeTimers();
    global.fetch = jest.fn(
      (_path: string, request: RequestInit) =>
        new Promise((_resolve, reject) => {
          request.signal!.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
        }),
    ) as unknown as typeof fetch;

    const settled = sendEventRequest("GET", "/x").catch((e: unknown) => e);
    await jest.advanceTimersByTimeAsync(10 * 60 * 1000);
    const failure = (await settled) as Error & { code?: string };

    expect(failure).toBeInstanceOf(Error);
    expect(failure.name).not.toBe("AbortError");
    expect(failure.code).toBe("CLIENT-004");
  });

  it("호출부가 요청 도중 취소하면 fetch 도 끊기고 AbortError 가 그대로 나온다", async () => {
    const caller = new AbortController();
    global.fetch = jest.fn(
      (_path: string, request: RequestInit) =>
        new Promise((_resolve, reject) => {
          request.signal!.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
        }),
    ) as unknown as typeof fetch;

    const settled = sendEventRequest("GET", "/x", { signal: caller.signal }).catch((e: unknown) => e);
    caller.abort();
    const failure = (await settled) as Error & { code?: string };

    expect(failure).toBeInstanceOf(DOMException);
    expect(failure.name).toBe("AbortError");
  });
});
