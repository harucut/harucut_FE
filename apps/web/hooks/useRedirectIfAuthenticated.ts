"use client";

import { useEffect, useEffectEvent } from "react";
import { useRouter } from "next/navigation";
import { reissueAccessToken } from "@/lib/clientApi";

/**
 * 이미 로그인된 경우 로그인/회원가입 접근 차단
 *
 * 쓸 수 없는 세션(탈퇴 대기·탈퇴)은 「로그인 안 됨」으로 오지만 상태는 함께 온다(app/api/auth/session).
 * `onUnusableSession` 을 주면 그 상태를 받는다 — 로그인 화면이 탈퇴 대기 계정에 탈퇴 취소를 묻는 자리다.
 */
export function useRedirectIfAuthenticated(
  targetPath: string = "/home",
  onUnusableSession?: (userStatus: string) => void,
  /** true 면 묻지 않는다(브라우저에서 한 번 본다). 첫 화면이 「프록시가 이미 확인한 새 화면」이면 묻지 않는 자리다. */
  skipCheck?: () => boolean,
) {
  const router = useRouter();
  // 콜백은 렌더마다 새 함수라 effect 를 다시 돌리지 않게 Effect Event 로 읽는다.
  const onUnusable = useEffectEvent((userStatus: string) => onUnusableSession?.(userStatus));
  const shouldSkip = useEffectEvent(() => skipCheck?.() ?? false);

  useEffect(() => {
    if (shouldSkip()) return;
    let cancelled = false;

    const readSession = async () => {
      const res = await fetch("/api/auth/session", {
        method: "GET",
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) return null;
      return (await res.json()) as { authenticated?: boolean; userStatus?: string | null; canRefresh?: boolean };
    };

    const checkSession = async () => {
      try {
        let data = await readSession();
        if (!data || cancelled) return;

        /*
          access(30분)가 만료돼도 refresh(14일)가 남아 있으면 로그인 기록이 있는 사람이다. 재발급을 한 번 해 보고 다시 묻는다.
          살아 있는 access 를 든 사람은 여기 오기 전에 프록시가 이미 보냈다(proxy.ts isAuthEntry).
          재발급은 탭에 하나만 돈다(reissueAccessToken) — refresh 회전이 겹치지 않게.
        */
        if (!data.authenticated && !data.userStatus && data.canRefresh) {
          if ((await reissueAccessToken()) !== "ok" || cancelled) return;
          data = await readSession();
          if (!data || cancelled) return;
        }

        if (!data.authenticated) {
          if (data.userStatus) onUnusable(data.userStatus);
          return;
        }

        router.replace(targetPath);
      } catch (error) {
        console.error("Failed to verify auth session", error);
      }
    };

    void checkSession();

    return () => {
      cancelled = true;
    };
  }, [router, targetPath]);
}
