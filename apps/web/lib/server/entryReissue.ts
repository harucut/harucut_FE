import type { NextRequest } from "next/server";
import { clientIpFrom } from "@/lib/server/clientIp";
import { adaptSetCookiesForRequest, getSetCookieHeaders } from "@/lib/server/setCookies";

/**
 * 첫 화면·로그인·가입에 refresh 만 들고 온 사람의 access 를 **화면을 그리기 전에** 다시 받는다(proxy.ts).
 *
 * 왜 쿠키만 보고 홈으로 보내지 않는가 — refresh 는 서버가 먼저 끊을 수 있다(비밀번호 변경·전체 로그아웃·
 * 재사용 감지·기기 수 초과). 죽은 refresh 를 든 사람을 홈으로 보내면 홈이 「로그인 만료」를 띄워 로그인으로
 * 돌려보내고, 로그인은 같은 쿠키를 보고 다시 홈으로 보내 끝없이 돈다. 서버에 한 번 물어 살아 있을 때만 보낸다.
 *
 * 돌려준 Set-Cookie 는 **어떤 응답이든 반드시 실어야 한다** — refresh 는 회전하므로, 새 쿠키를 버리면 브라우저에
 * 남은 옛 refresh 가 다음 재발급에서 재사용으로 잡혀 세션이 끊긴다.
 *
 * 실패(죽은 refresh·장애·시간 초과)는 빈 배열이다 — 그 사람은 화면을 그대로 본다.
 */
const ENTRY_REISSUE_DEADLINE_MS = 5_000;

export async function reissueOnEntry(req: NextRequest): Promise<string[]> {
  const base = process.env.NEXT_PUBLIC_BASE_URL;
  const refresh = req.cookies.get("refreshToken")?.value;
  if (!base || !refresh) return [];

  const headers: Record<string, string> = { cookie: `refreshToken=${refresh}` };
  // 백엔드의 IP 기준 제한이 이 BFF 하나로 몰리지 않게 사용자 IP 를 넘긴다(app/api/client/_proxy.ts 와 같다).
  const secret = process.env.BFF_SHARED_SECRET;
  const clientIp = clientIpFrom(req.headers);
  if (secret && clientIp) {
    headers["x-harucut-bff-secret"] = secret;
    headers["x-harucut-client-ip"] = clientIp;
  }

  try {
    const res = await fetch(new URL("/api/harucut/reissue", base), {
      method: "POST",
      headers,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(ENTRY_REISSUE_DEADLINE_MS),
    });
    if (!res.ok) return [];
    return adaptSetCookiesForRequest(getSetCookieHeaders(res.headers), req);
  } catch {
    return [];
  }
}

/** Set-Cookie 목록에서 새 accessToken 값을 꺼낸다. 없으면 null. */
export function accessTokenFromSetCookies(setCookies: string[]): string | null {
  for (const cookie of setCookies) {
    const match = /^\s*accessToken=([^;]*)/.exec(cookie);
    if (match?.[1]) return match[1];
  }
  return null;
}
