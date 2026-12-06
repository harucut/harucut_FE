"use client";

import { useEffect, useRef, type RefObject } from "react";
import { createBeautyRenderer } from "@/lib/beautyGpu";
import { disableCaptureBeauty } from "@/lib/captureBeauty";
import { drawSkinMask, preloadFaceBeauty, trackFaces } from "@/lib/faceSkinMask";

/** 미리보기 캔버스의 긴 변 상한. 화면에는 줄여 보이므로 이 이상은 GPU 일만 늘린다. */
const PREVIEW_MAX_SIDE = 1280;
/**
 * 얼굴을 다시 찾는 간격. 1초에 10번이 상한이고, 한 번에 오래 걸리는 폰은 그 3배 간격으로 늦춘다 — 얼굴 찾기는
 * 메인 스레드에서 돌아 화면 그리기를 막는다(한 번 30ms 면 100ms 마다, 60ms 면 180ms 마다).
 */
const TRACK_MIN_INTERVAL_MS = 100;

/**
 * 촬영 미리보기에 기본 보정을 입혀 그린다(lib/beautyGpu.ts 와 같은 셰이더 — 셔터가 저장하는 사진과 같은 보정).
 * 영상(`video`)은 그대로 재생하고 이 캔버스가 그 위를 덮는다. 새 프레임이 올 때만 그린다.
 * 그리지 못하면(WebGL 실패) 스스로 숨어 원본 영상이 보이고, 셔터도 보정 없이 찍게 한다 — 화면과 저장본이 같아야 한다.
 * 얼굴 찾기 모델(lib/faceSkinMask.ts)은 여기서 받기 시작한다. 받는 동안은 화면 전체 톤만 입힌다(셔터도 같다).
 */
export function BeautyPreview({ videoRef, className }: { videoRef: RefObject<HTMLVideoElement | null>; className: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const renderer = createBeautyRenderer(canvas);
    if (!renderer) {
      canvas.hidden = true;
      disableCaptureBeauty();
      return;
    }
    void preloadFaceBeauty();
    const mask = document.createElement("canvas");
    let hasMask = false;
    let lastTrackAt = -Infinity;
    let trackInterval = TRACK_MIN_INTERVAL_MS;
    let stopped = false;
    let lastTime = -1;
    /** 지금 걸어 둔 다음 프레임 예약. 취소할 때 어느 쪽인지 알아야 한다. */
    let pending: { video: HTMLVideoElement; id: number } | { id: number } | null = null;
    const cancel = () => {
      if (!pending) return;
      if ("video" in pending) pending.video.cancelVideoFrameCallback(pending.id);
      else cancelAnimationFrame(pending.id);
      pending = null;
    };
    const schedule = () => {
      const video = videoRef.current;
      // 새 영상 프레임이 올 때만 그린다. 없는 브라우저는 화면 주기(rAF)로 보고 같은 프레임은 건너뛴다.
      pending =
        video && "requestVideoFrameCallback" in video
          ? { video, id: video.requestVideoFrameCallback(() => render()) }
          : { id: requestAnimationFrame(() => render()) };
    };
    const render = () => {
      pending = null;
      if (stopped) return;
      const video = videoRef.current;
      if (video && video.readyState >= 2 && video.videoWidth > 0 && video.currentTime !== lastTime) {
        lastTime = video.currentTime;
        const scale = Math.min(1, PREVIEW_MAX_SIDE / Math.max(video.videoWidth, video.videoHeight));
        const width = Math.round(video.videoWidth * scale);
        const height = Math.round(video.videoHeight * scale);
        const now = performance.now();
        if (now - lastTrackAt >= trackInterval) {
          const faces = trackFaces(video);
          if (faces) {
            const took = performance.now() - now;
            trackInterval = Math.max(TRACK_MIN_INTERVAL_MS, took * 3);
            lastTrackAt = now;
            hasMask = drawSkinMask(mask, faces, width, height);
          }
        }
        if (!renderer.draw(video, width, height, hasMask ? mask : null)) {
          canvas.hidden = true;
          stopped = true;
          disableCaptureBeauty();
          return;
        }
      }
      schedule();
    };
    // 카메라를 바꾸거나 멈췄다 켜면 걸어 둔 영상 프레임 예약이 오지 않을 수 있다. 1초마다 다시 건다.
    const watchdog = window.setInterval(() => {
      cancel();
      schedule();
    }, 1000);
    schedule();
    return () => {
      stopped = true;
      window.clearInterval(watchdog);
      cancel();
      renderer.dispose();
    };
  }, [videoRef]);

  return <canvas ref={canvasRef} aria-hidden className={className} />;
}
