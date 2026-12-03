"use client";

import { useEffect, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { useGuestTrialStore } from "@/lib/guestTrialStore";
import { useShootSession } from "@/lib/shootSessionStore";
import { FRAME_LAYOUTS } from "@/constants/frameLayouts";
import { MAX_SHOTS, useShootingCamera } from "@/components/capture/useShootingCamera";

export { TIMER_OPTIONS, type TimerSeconds } from "@/components/capture/useShootingCamera";

/**
 * 개인 촬영(/create/capture). 카메라·카운트다운·한 장 찍기는 행사·부스와 같은 훅이다(components/capture/useShootingCamera).
 * 여기는 개인 촬영만의 일 — 찍은 사진을 개인 촬영 저장소에 담고, 다 찍으면 고르기 화면으로 보낸다.
 */
export function useCaptureFlow() {
  const router = useRouter();
  const setNotice = useGuestTrialStore((state) => state.setNotice);
  const { frameId, shots, addShotPhoto, resetShots } = useShootSession();
  const slot = useMemo(() => (frameId ? (FRAME_LAYOUTS[frameId]?.slots[0] ?? null) : null), [frameId]);

  const flow = useShootingCamera({
    slot,
    shotCount: shots.length,
    onShot: addShotPhoto,
    onReset: resetShots,
    // 촬영 화면 기록을 고르기 화면으로 바꿔 낀다. 쌓으면 고르기 화면에서 뒤로 갈 때 다 찍은 촬영
    // 화면에 들렀다가(아래 effect) 곧장 되돌아와, 뒤로가기가 먹지 않는 것처럼 보인다.
    onComplete: () => router.replace("/create/select"),
    notify: setNotice,
  });
  const { isShooting } = flow;

  // 프레임 없이 들어오면 되돌리기
  useEffect(() => {
    if (!frameId) router.replace("/create");
  }, [frameId, router]);

  /*
    다 찍었으면 이 화면에 머물 일이 없다 — 고르기 화면으로 넘긴다(2026-11-14).

    다 찍는 순간에도 넘기지만(onComplete), 새로고침·「이어서 만들기」로 다 찍은 채 들어와도
    같은 자리로 보낸다. 예전에는 그때 셔터가 「처음부터 다시 찍을까요?」를 물었다 — 다 찍은 뒤에는
    고르기만 남았고, 다시 찍는 길은 고르기 화면의 「다시 찍기」 하나다.
  */
  useEffect(() => {
    if (!isShooting && shots.length >= MAX_SHOTS) router.replace("/create/select");
  }, [isShooting, shots.length, router]);

  /*
    찍던 사진은 이어 찍지 않는다(2026-11-15 「찍던 사진 있음은 대체 왜 안 빠지는 거냐고 삭제하라고」 — 「도중에 나가면
    새로 찍어야지」). 덜 찍은 채로 이 화면에 들어오면(새로고침, 앱이 백그라운드에서 죽은 문서를 다시 띄움) 그 사진을 비우고
    0/8 부터 다시 찍는다. 다 찍은 채로 들어오면 위 effect 가 고르기로 보낸다. 들어오는 순간 한 번만 본다 — 찍는 동안
    늘어나는 사진을 비우면 안 된다.
  */
  const enteredRef = useRef(false);
  useEffect(() => {
    if (enteredRef.current) return;
    enteredRef.current = true;
    if (shots.length > 0 && shots.length < MAX_SHOTS) resetShots();
  }, [shots.length, resetShots]);

  // 찍는 동안 통신이 끊겨도(여행 중) 고르기·꾸미기·완성까지 갈 수 있게 다음 화면들을 미리 받아 둔다.
  useEffect(() => {
    router.prefetch("/create/select");
    router.prefetch("/create/decorate");
    router.prefetch("/create/result");
  }, [router]);

  return flow;
}
