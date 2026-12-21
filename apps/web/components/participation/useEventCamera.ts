"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * 부스 담당자의 카메라 점검(BoothCameraPreview) — 켜서 보여 주기만 한다.
 *
 * 손님 촬영은 개인 촬영과 같은 훅이다(components/capture/useShootingCamera, 2026-11-30). 예전에는 이 훅이
 * 행사·부스 촬영도 맡아 한 장 찍기(capture)가 있었다.
 */
type EventCameraState = "idle" | "starting" | "ready" | "denied" | "unsupported" | "error";

export function useEventCamera() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const generationRef = useRef(0);
  const [state, setState] = useState<EventCameraState>("idle");

  const stop = useCallback(() => {
    generationRef.current += 1;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setState("idle");
  }, []);

  const start = useCallback(async () => {
    const generation = ++generationRef.current;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext) {
      setState("unsupported");
      return;
    }
    setState("starting");
    try {
      // 점검 화면은 늘 세로 3:4 칸이다 — 세로로 긴 해상도를 청한다.
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "user",
          width: { ideal: 2160 },
          height: { ideal: 3840 },
        },
        audio: false,
      });
      // 늦게 끝난 요청이 그사이 시작된 다른 회차의 카메라를 덮지 않게 한다.
      if (generation !== generationRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      if (generation === generationRef.current) setState("ready");
    } catch (error) {
      if (generation !== generationRef.current) return;
      const name = (error as { name?: string } | null)?.name;
      setState(name === "NotAllowedError" || name === "SecurityError" ? "denied" : "error");
    }
  }, []);

  useEffect(() => () => {
    generationRef.current += 1;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  return { videoRef, state, start, stop };
}
