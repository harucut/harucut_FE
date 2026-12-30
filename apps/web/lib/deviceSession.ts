"use client";

import { forgetStudioAccess } from "@/hooks/useStudioAccess";
import { getApiErrorDetails } from "@/lib/apiError";
import { clientApi } from "@/lib/clientApi";
import { unregisterPushDevice } from "@/lib/pushDevices";
import { DEFAULT_REQUEST_DEADLINE_MS, withRequestDeadline } from "@/lib/requestDeadline";

/**
 * 이 기기의 로그인을 끊는다. 마이페이지·부스·약관 재동의 창이 같은 순서를 쓴다.
 *
 * 1. 업체 공간 접근 기억을 버린다.
 * 2. 서버 푸시를 해제한다 — 쿠키가 있어야 하므로 로그아웃보다 먼저다. 실패해도 로그아웃은 한다.
 * 3. 서버 세션을 끊는다. 이미 끊긴 세션(401)도 나간 것이다. 그 밖의 실패는 던진다 — 쿠키가 남아 아직 그 계정이다.
 *
 * 기기에 남은 사진·초안 지우기(`clearLocalUserData`)는 부르는 쪽이 이어서 한다. 편집기 스토어를 끌고 와서,
 * 부스와 약관 창은 쓸 때만 불러온다.
 */
export async function endDeviceSession() {
  forgetStudioAccess();
  await unregisterPushDevice();
  try {
    await withRequestDeadline(DEFAULT_REQUEST_DEADLINE_MS, (signal) =>
      clientApi.delete("/api/client/logout", { signal }),
    );
  } catch (error) {
    if (getApiErrorDetails(error).status !== 401) throw error;
  }
}
