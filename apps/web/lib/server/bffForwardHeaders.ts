import { headers } from "next/headers";
import { bffIdentityHeaders } from "@/lib/server/clientIp";

/**
 * 서버 컴포넌트·route 가 백엔드를 직접 부를 때 싣는 BFF 헤더(app/api/client/_proxy.ts 와 같은 규칙 — `bffIdentityHeaders`).
 * 비밀이 없으면 요청 헤더를 읽지도 않고 비운다.
 */
export async function bffForwardHeaders(): Promise<Record<string, string>> {
  if (!process.env.BFF_SHARED_SECRET) return {};
  return bffIdentityHeaders(await headers());
}
