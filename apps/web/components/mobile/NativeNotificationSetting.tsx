"use client";

import { useState } from "react";
import { useInNativeShell } from "@/hooks/useInNativeShell";
import { nativeRequestNotificationPermission } from "@/lib/nativeBridge";
import { registerPushDevice } from "@/lib/pushDevices";
import { Sentences } from "@/components/ui/Sentences";
import { Busy } from "@/components/ui/Busy";

/**
 * 앱에서만 보이는 알림 설정.
 *
 * 왜 여기서 묻나 — 알림 권한은 **한 번 거절하면 시스템이 다시 묻지 않는다.** 그래서 앱이
 * 처음 켜지는 순간처럼 맥락 없는 자리에서 띄우면 대개 거절당하고, 그 뒤로는 되돌릴 방법이
 * 설정 앱뿐이다. 무엇에 쓰는지 읽고 사용자가 직접 누르는 자리에 둔다.
 *
 * 브라우저에서는 렌더하지 않는다 — WebView 밖에서는 셸이 없어 아무 일도 일어나지 않는다.
 *
 * 셸 여부는 `useInNativeShell` 로 읽는다(hooks/useInNativeShell.ts — 왜 effect 가 아닌지도 거기).
 *
 * **약속하는 범위를 좁게 쓴다.** 이 알림은 웹이 완성 응답을 받은 뒤에 셸에 던지는
 * 로컬 알림이라(app/create/result/page.tsx), 앱을 완전히 벗어나면 OS 가 WebView 의 JS 를
 * 멈춰 아무것도 뜨지 않는다. 앱을 떠난 사이의 알림은 서버 푸시가 맡는다
 * (docs/mobile-shell.md 「알림을 눌렀을 때」).
 */
export function NativeNotificationSetting() {
  const inShell = useInNativeShell();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  if (!inShell) return null;

  const handleEnable = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const result = await nativeRequestNotificationPermission();
      // 권한을 받았으면 서버 푸시 기기도 등록한다 — 앱을 꺼 둬도 완성되면 알려 줄 수 있다.
      const pushed = result?.ok ? await registerPushDevice() : false;
      setNotice(
        result?.ok
          ? pushed
            ? "알림을 켰어요. 사진이 완성되면 알려드릴게요."
            : "알림을 켰어요. 앱을 켜 둔 동안 완성되면 알려드릴게요."
          : (result?.reason ?? "알림을 켜지 못했어요."),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <p className="text-[13px] font-bold">알림</p>
      <p className="text-[12px] leading-[1.6] text-(--hc-muted)">
        <Sentences text="네컷 합성은 최대 1분 넘게 걸려요. 앱을 켜 둔 채 다른 화면을 보고 있으면 다 됐을 때 알려드려요." />
      </p>
      <button
        type="button"
        onClick={() => void handleEnable()}
        disabled={busy}
        className="hc-button-secondary h-11 self-start rounded-full border px-6 text-[13px] font-semibold disabled:opacity-50"
      >
        {busy ? <Busy>여는 중</Busy> : "알림 켜기"}
      </button>
      {notice ? (
        <p className="text-[12px] font-medium text-(--hc-muted)">{notice}</p>
      ) : null}
    </div>
  );
}
