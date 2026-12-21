import { isIP } from "node:net";

/**
 * 백엔드에 넘길 방문자 IP — BFF 비밀과 함께 실어 백엔드의 요청 제한이 방문자 단위로 걸리게 한다(아래 bffIdentityHeaders).
 *
 * `x-real-ip` 를 먼저 본다. Vercel 은 이 값과 `x-forwarded-for` 를 엣지에서 덮어써 방문자가 꾸밀 수 없고(둘이 같다),
 * 자체 호스팅의 nginx 도 `x-real-ip` 는 접속 주소로 채운다. 반면 `x-forwarded-for` 는 앞단이 덮어쓰지 않고 덧붙이면 맨 앞
 * 값을 방문자가 정한다. 없을 때만 그 첫 값을 쓴다.
 *
 * IP 모양이 아니면 버린다(2026-11-30 보안 점검). 쉼표로 여러 개를 이어 붙인 값을 통째로 넘기면 백엔드가 무엇을 고를지 모른다.
 */
export function clientIpFrom(headers: Pick<Headers, "get">): string | null {
  const candidates = [headers.get("x-real-ip"), headers.get("x-forwarded-for")?.split(",")[0]];
  for (const raw of candidates) {
    const value = raw?.trim();
    if (value && isIP(value) !== 0) return value;
  }
  return null;
}

/**
 * 방문자 IP 를 BFF 비밀과 함께 싣는 헤더 한 쌍. 백엔드는 비밀이 맞을 때만 이 IP 로 요청 제한을 건다.
 * 비밀이 없거나 IP 를 모르면 비운다 — 백엔드는 접속 IP(이 서버)로 판정한다. 비밀은 서버 전용 env 다(NEXT_PUBLIC_ 금지).
 */
export function bffIdentityHeaders(headers: Pick<Headers, "get">): Record<string, string> {
  const secret = process.env.BFF_SHARED_SECRET;
  const clientIp = secret ? clientIpFrom(headers) : null;
  return secret && clientIp
    ? { "x-harucut-bff-secret": secret, "x-harucut-client-ip": clientIp }
    : {};
}
