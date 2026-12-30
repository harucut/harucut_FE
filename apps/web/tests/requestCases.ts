/**
 * API 어댑터 한 벌을 「무슨 요청을 보내고 무엇을 돌려주는가」로 못 박는 표 러너.
 *
 * 화면 테스트는 `lib/**Api.ts` 를 통째로 목으로 바꾼다. 그래서 어댑터의 경로·메서드·본문은
 * 어떤 테스트도 지나가지 않았다 — 경로 한 글자가 바뀌어도 초록불이었다. 여기서는 **네트워크
 * 경계(`fetch`)만** 바꾸고 `clientApi`·`eventTransport`·`apiEnvelope` 는 진짜를 돌린다.
 *
 * 항목 하나가 세 가지를 본다.
 *  1. 요청 — 메서드, 경로(인코딩·쿼리 포함), 본문, 쿠키 동봉 여부, 자격 헤더
 *  2. 돌려주는 값 — 봉투에서 꺼낸 값, `data` 가 없을 때(던지나, 기본값인가)
 *  3. 실패 — 서버 코드·상태가 `ApiRequestError` 로 그대로 올라오나
 *
 * 기대값은 표에 **글자로** 적는다. 운영 코드의 상수를 가져다 쓰면 둘이 같이 틀린다.
 */
import { ApiRequestError } from "@/lib/clientApi";
import { EmptyResponseError } from "@/lib/apiEnvelope";

type SentRequest = {
  method: string;
  path: string;
  /** 본문이 없으면 undefined. JSON 이면 풀어서 담는다. */
  body: unknown;
  credentials: RequestCredentials | undefined;
  cache: RequestCache | undefined;
  headers: Record<string, string>;
  signal: AbortSignal | null | undefined;
};

export type RequestCase = {
  name: string;
  call: () => Promise<unknown>;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  /** 보내야 하는 JSON 본문. 적지 않으면 「본문이 없어야 한다」를 본다. */
  body?: unknown;
  /** 서버가 `data` 에 실어 주는 값. 적지 않으면 `{ ok: true }`. */
  data?: unknown;
  /** 그 `data` 에 돌려줘야 하는 값. 적지 않으면 `data` 그대로. */
  returns?: unknown;
  /** `data` 키 없이 200 이 오면: "throws" = EmptyResponseError, 아니면 돌려줘야 하는 값. */
  empty: "throws" | { value: unknown };
  /** 꼭 실려야 하는 헤더(소문자 이름). */
  headers?: Record<string, string>;
  /** 실리면 안 되는 헤더(소문자 이름). */
  absentHeaders?: string[];
  credentials?: RequestCredentials;
  cache?: RequestCache;
};

function envelope(data?: unknown) {
  return data === undefined ? { code: "GEN-000", status: 200 } : { code: "GEN-000", status: 200, data };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

/** `fetch` 를 가짜로 바꾸고 보낸 요청을 모은다. 응답은 넣은 순서대로 하나씩 나간다. */
export function installFetchRecorder() {
  const sent: SentRequest[] = [];
  const queue: Array<() => Response> = [];
  const original = global.fetch;

  global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });
    sent.push({
      method: init?.method ?? "GET",
      path: typeof input === "string" ? input : String(input),
      body: typeof init?.body === "string" ? JSON.parse(init.body) : init?.body ?? undefined,
      credentials: init?.credentials,
      cache: init?.cache,
      headers,
      signal: init?.signal,
    });
    const next = queue.shift();
    if (!next) throw new Error(`예상하지 않은 요청: ${init?.method ?? "GET"} ${String(input)}`);
    return next();
  }) as unknown as typeof fetch;

  return {
    sent,
    respondData: (data?: unknown) => queue.push(() => jsonResponse(envelope(data))),
    respondError: (status: number, code: string, message: string, data?: unknown) =>
      queue.push(() => jsonResponse({ code, status, message, ...(data === undefined ? {} : { data }) }, status)),
    respondRaw: (make: () => Response) => queue.push(make),
    restore: () => {
      global.fetch = original;
    },
  };
}

type FetchRecorder = ReturnType<typeof installFetchRecorder>;

type Defaults = Pick<RequestCase, "credentials" | "headers" | "absentHeaders">;

/**
 * 표의 항목마다 요청·빈 응답·실패 세 가지를 돌린다.
 *
 * `defaults` 는 그 어댑터 전부에 해당하는 것(회원 API 는 쿠키를 싣는다 등)이다.
 */
export function describeRequestCases(title: string, cases: RequestCase[], defaults: Defaults = {}) {
  describe(title, () => {
    let recorder: FetchRecorder;

    beforeEach(() => {
      recorder = installFetchRecorder();
    });
    afterEach(() => {
      recorder.restore();
    });

    describe.each(cases)("$name", (item) => {
      const data = "data" in item ? item.data : { ok: true };
      const returns = "returns" in item ? item.returns : data;

      it(`${item.method} ${item.path} 를 보내고 응답을 돌려준다`, async () => {
        recorder.respondData(data);

        await expect(item.call()).resolves.toEqual(returns);

        expect(recorder.sent).toHaveLength(1);
        const request = recorder.sent[0];
        expect(request.method).toBe(item.method);
        expect(request.path).toBe(item.path);
        if ("body" in item) {
          expect(request.body).toEqual(item.body);
          expect(request.headers["content-type"]).toBe("application/json");
        } else {
          expect(request.body).toBeUndefined();
          expect(request.headers["content-type"]).toBeUndefined();
        }
        const credentials = item.credentials ?? defaults.credentials;
        if (credentials) expect(request.credentials).toBe(credentials);
        if (item.cache) expect(request.cache).toBe(item.cache);
        for (const [name, value] of Object.entries({ ...defaults.headers, ...item.headers })) {
          expect(request.headers[name]).toBe(value);
        }
        for (const name of [...(defaults.absentHeaders ?? []), ...(item.absentHeaders ?? [])]) {
          expect(request.headers[name]).toBeUndefined();
        }
      });

      if (item.empty === "throws") {
        it("200 인데 data 가 없으면 EmptyResponseError 로 끊는다", async () => {
          recorder.respondData();

          await expect(item.call()).rejects.toBeInstanceOf(EmptyResponseError);
        });
      } else {
        const emptyValue = item.empty.value;
        it(`200 인데 data 가 없으면 ${JSON.stringify(emptyValue) ?? "undefined"} 를 돌려준다`, async () => {
          recorder.respondData();

          await expect(item.call()).resolves.toEqual(emptyValue);
        });
      }

      it("서버가 거절하면 상태·코드·문구를 ApiRequestError 로 그대로 올린다", async () => {
        recorder.respondError(409, "TEST-409", "거절됨");

        const error = await item.call().then(
          () => null,
          (reason: unknown) => reason,
        );

        expect(error).toBeInstanceOf(ApiRequestError);
        expect(error).toMatchObject({ status: 409, code: "TEST-409", apiMessage: "거절됨" });
        // 한 번만 보낸다 — 실패를 조용히 다시 보내지 않는다.
        expect(recorder.sent).toHaveLength(1);
      });
    });
  });
}
