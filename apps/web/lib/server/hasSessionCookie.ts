import { cookies } from "next/headers";

/**
 * 로그인 쿠키(accessToken 또는 refreshToken)가 있는가. 공개 화면(/pricing·/terms·/privacy)이 회원에게는
 * 앱 네비, 비회원에게는 마케팅 헤더를 주려고 본다. 값이 맞는지는 보지 않는다 — 껍데기를 고르는 판정일 뿐,
 * 보호 경로 판정은 `proxy.ts` 가 한다.
 */
export async function hasSessionCookie() {
  const jar = await cookies();
  return Boolean(jar.get("accessToken")?.value || jar.get("refreshToken")?.value);
}
