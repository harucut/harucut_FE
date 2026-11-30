"use client";

import { FRAME_LAYOUTS } from "@/constants/frameLayouts";
import { CaptureScreen } from "@/components/capture/CaptureScreen";
import { useShootSession } from "@/lib/shootSessionStore";
import { useUnsavedWorkGuard } from "@/hooks/useUnsavedWorkGuard";
import { useCaptureFlow } from "./_hooks/useCaptureFlow";

/**
 * 개인 촬영. 화면은 행사·부스와 같은 CaptureScreen 이다 — 여기는 개인 촬영 저장소와 잇기만 한다.
 * 촬영 중에는 프레임을 씌우지 않고, 고른 프레임의 칸 비율만 프리뷰에 반영한다. 프레임은 고르기 화면부터 보인다.
 */
export default function CapturePage() {
  const flow = useCaptureFlow();
  const { frameId, shots } = useShootSession();
  // 찍은 컷이 있는데 아직 저장 전이면, 새로고침/이탈 시 유실 경고를 띄운다.
  useUnsavedWorkGuard(shots.length > 0);
  const slot = frameId ? (FRAME_LAYOUTS[frameId]?.slots[0] ?? null) : null;
  return <CaptureScreen flow={flow} slot={slot} />;
}
