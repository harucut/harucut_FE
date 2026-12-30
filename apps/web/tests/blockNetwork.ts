import http from "node:http";
import https from "node:https";

/**
 * 단위 테스트가 실수로 진짜 네트워크를 타면 그 자리에서 실패시킨다.
 * 요청은 테스트가 직접 흉내 낸다(`global.fetch = jest.fn()`). 흉내 내지 않은 요청만 여기 걸린다.
 */
export function blockNetwork() {
  const refuse = (target: unknown): never => {
    throw new Error(`테스트에서 진짜 네트워크 요청이 나갔습니다: ${String(target)}`);
  };
  const describe = (input: unknown) => {
    if (typeof input === "string" || input instanceof URL) return input;
    const { url, protocol, hostname, host, path } = (input ?? {}) as Record<string, unknown>;
    return url ?? `${protocol ?? "http:"}//${hostname ?? host ?? "localhost"}${path ?? ""}`;
  };

  globalThis.fetch = async (input) => refuse(describe(input));
  for (const client of [http, https]) {
    client.request = ((input: unknown) => refuse(describe(input))) as typeof client.request;
    client.get = client.request as typeof client.get;
  }
  if (typeof XMLHttpRequest !== "undefined") {
    const { open } = XMLHttpRequest.prototype;
    XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL) {
      this.send = () => refuse(url);
      open.call(this, method, url, true);
    };
  }
}
