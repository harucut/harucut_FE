"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { GuestNoticeState } from "@/lib/guestTrialStore";
import { nativeHaptic } from "@/lib/nativeBridge";
import { applyBeautyToCanvas } from "@/lib/beautyGpu";
import { isCaptureBeautyOn } from "@/lib/captureBeauty";
import { centerCrop, cropPhotoToPreviewThenSlot } from "@/lib/canvas/captureCrop";
import { prepareStillCapture, takeStillBitmap } from "@/lib/canvas/stillCapture";
import { facingConstraint, facingFromTrack, isHandheldCameraDevice, type CameraFacingMode } from "@/lib/cameraFacing";

// 촬영 총 장수. 개인 촬영과 행사·부스 촬영이 같다 — 8장을 찍고 4장을 고른다(2026-11-30 「둘을 완벽하게 동일한걸로 해」).
export const MAX_SHOTS = 8;
const subscribeNever = () => () => undefined;
const isHandheld = () => isHandheldCameraDevice(navigator.userAgent, navigator.maxTouchPoints ?? 0);
/**
 * 같은 컷을 다시 거는 최대 횟수. 이걸 넘기면 촬영을 멈추고 사람에게 알린다.
 *
 * 무한히 다시 걸지 않는 이유 — 실패는 셔터음과 진동을 이미 낸 뒤라, 그대로 두면
 * 아무 설명 없이 간격마다 소리만 나는 화면이 된다.
 */
const MAX_CAPTURE_RETRIES = 2;
/**
 * 선택 가능한 타이머 간격(초). 0 은 「제한 없음」 — 타이머 없이 셔터를 누를 때마다 한 장씩 찍는다
 * (2026-12-03 「타이머 시간 제한 없이 찍을 수 있는 것도 버튼 넣어줘」). 첫 셔터가 곧 첫 장이다.
 */
export const MANUAL_TIMER = 0;
export const TIMER_OPTIONS = [3, 5, 8, MANUAL_TIMER] as const;
export type TimerSeconds = (typeof TIMER_OPTIONS)[number];

/** 다음 컷까지 셀 초. 제한 없음이면 세지 않는다(null) — 셔터를 기다린다. */
function countdownFor(timerSeconds: TimerSeconds): number | null {
  return timerSeconds === MANUAL_TIMER ? null : timerSeconds;
}

type ShootingState = {
  isShooting: boolean;
  countdown: number | null;
  /**
   * 촬영 회차. 한 컷이 끝날 때마다 올라간다.
   *
   * 카운트다운 타이머를 **반드시** 처음부터 다시 돌리려고 둔다. 셔터로 직접 찍은 사람은
   * 세던 초를 버리고 다음 컷을 준비할 시간을 온전히 받아야 하는데, `countdown` 값만 보면
   * 그게 안 된다 — 카운트가 이미 최대값일 때(간격의 첫 1초 안에) 누르면 값이 그대로라
   * effect 가 다시 돌지 않고, 이미 흐르던 1초가 이어져 첫 칸이 짧아진다.
   */
  cycle: number;
};


/** 촬영 칸의 치수. 한 레이아웃의 칸은 모두 치수가 같아 첫 칸 하나로 정한다. */
export type CaptureSlot = { width: number; height: number };

export type ShootingCameraOptions = {
  /** 찍을 칸. 없으면(프레임을 아직 모름) 카메라를 켜지 않는다. */
  slot: CaptureSlot | null;
  /** 지금까지 담긴 장수. 사진은 부르는 쪽이 들고 있다. */
  shotCount: number;
  /** 한 장이 찍혔다(JPEG data URL). */
  onShot: (photoDataUrl: string) => void;
  /** 찍던 사진을 버린다 — 찍는 도중 화면을 벗어났을 때. */
  onReset: () => void;
  /** 8장을 다 찍었다. 고르기로 넘어간다. */
  onComplete: () => void;
  /** 카메라·저장 실패 안내. */
  notify: (notice: GuestNoticeState) => void;
  /**
   * 카메라를 켜지 못했다. 주면 안내(notify) 대신 이걸 부른다 — 행사 참가는 인앱 브라우저에서 여는 사람이 많아
   * 「다른 브라우저로 열기」·「링크 복사」가 있는 자기 안내 화면을 띄운다(CameraProblem).
   */
  onCameraProblem?: (problem: CameraProblemKind) => void;
};

export type CameraProblemKind = "denied" | "unsupported" | "error";

/**
 * 카메라 촬영 한 벌 — 개인 촬영(/create/capture)과 행사·부스 촬영(CaptureAndSend)이 같이 쓴다.
 *
 * 화면은 components/capture/CaptureScreen.tsx 하나다. 사진을 어디에 담고 다 찍은 뒤 어디로 가는지만
 * 부르는 쪽이 정한다(옵션). 예전에는 행사가 따로 만든 카메라(useEventCamera)와 화면으로 4장을 찍었고, 같은 버그가
 * 한쪽에서만 생겼다(2026-11-30 카운트다운 숫자 겹침).
 */
export function useShootingCamera(options: ShootingCameraOptions) {
  const { slot, shotCount } = options;

  // 콜백은 렌더마다 새로 올 수 있다. 의존성에 넣으면 카메라 시작 함수가 매번 바뀌어 자동 시작 effect 가 다시 돈다.
  const optionsRef = useRef(options);
  useEffect(() => {
    optionsRef.current = options;
  });
  const setNotice = useCallback((notice: GuestNoticeState) => optionsRef.current.notify(notice), []);
  const addShotPhoto = useCallback((photo: string) => optionsRef.current.onShot(photo), []);
  const resetShots = useCallback(() => optionsRef.current.onReset(), []);
  const complete = useCallback(() => optionsRef.current.onComplete(), []);
  /** 카메라 실패를 알린다. 자기 안내 화면이 있으면 그쪽, 없으면 공용 안내. */
  const reportCameraProblem = useCallback((problem: CameraProblemKind, notice: GuestNoticeState) => {
    const handler = optionsRef.current.onCameraProblem;
    if (handler) handler(problem);
    else optionsRef.current.notify(notice);
  }, []);

  const [isCameraReady, setIsCameraReady] = useState(false);
  const [isCheckingCameraPermission, setIsCheckingCameraPermission] =
    useState(true);
  const [shooting, setShooting] = useState<ShootingState>({
    isShooting: false,
    countdown: null,
    cycle: 0,
  });
  const [cameraFacingMode, setCameraFacingMode] =
    useState<CameraFacingMode>("user");
  /*
    전면·후면을 바꾸는 중. 바꾸려면 지금 카메라를 끄고 새로 켜야 해서(폰은 둘을 함께 못 연다) 잠깐 꺼진 상태를 지난다.
    이미 허용한 사람에게 그 틈에 「카메라를 켜면… 허용해 주세요」와 「카메라 켜기」가 비쳤다(2026-12-05). 이 동안은 안내 대신 준비 중으로 본다.
  */
  const [isSwitchingCamera, setIsSwitchingCamera] = useState(false);
  // 타이머 간격은 "촬영 시작 전에만" 고를 수 있다(촬영 중에는 칩을 숨긴다 — 2026-11-15 「찍는 와중에는 시간 고르는 거 안 보이게」).
  const [timerSeconds, setTimerSeconds] = useState<TimerSeconds>(3);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraGenerationRef = useRef(0);
  /**
   * 스틸 촬영기. 이 기기에서 스틸이 영상보다 이득일 때만 채워진다(lib/canvas/stillCapture.ts).
   * null 이면 예전처럼 영상 프레임을 긁는다.
   */
  const stillCaptureRef = useRef<Awaited<
    ReturnType<typeof prepareStillCapture>
  > | null>(null);
  const shutterAudioRef = useRef<HTMLAudioElement | null>(null);
  const autoStartAttemptedRef = useRef(false);

  // 타이머와 즉시 촬영 버튼이 같은 샷을 중복 처리하지 않도록 마지막으로 끝낸 샷 인덱스를 기록
  const lastFinishedShotRef = useRef(-1);
  // shooting.isShooting의 동기 미러. 상태는 비동기라, 첫 셔터 더블탭처럼 리렌더 이전의
  // stale 클로저가 세션을 두 번 시작/리셋해 첫 장을 날리는 것을 막는 가드로 쓴다.
  const isShootingRef = useRef(false);
  /**
   * 촬영 회차 번호.
   *
   * 한 컷의 인코딩(toBlob → FileReader)은 비동기라, 그 사이에 화면을 떠나면(기기·브라우저의 뒤로 가기)
   * 언마운트 뒤에 결과가 돌아온다. 그대로 두면 떠난 세션에 사진이 얹히고, 마지막 컷을
   * 인코딩하던 중이었다면 떠난 화면에서 /create/select 로 다시 밀어 넣는다.
   * 시작·언마운트 때마다 번호를 올리고, 인코딩 전후로 번호가 같은지 본다.
   */
  const shootGenerationRef = useRef(0);
  /**
   * 이 컷을 만드는 데 연달아 실패한 횟수. 한 장이라도 담기면 0 으로 돌아간다.
   *
   * 실패는 대개 일시적이라(메모리가 모자라 인코딩이 빈손으로 끝난다) 몇 번은 다시 걸어
   * 보되, MAX_CAPTURE_RETRIES 를 넘기면 멈추고 알린다.
   */
  const captureFailuresRef = useRef(0);
  /** 제한 없음으로 시작했고 첫 장을 아직 안 찍었다(startShooting 아래 effect 가 찍는다). */
  const manualFirstShotRef = useRef(false);

  const handheld = useSyncExternalStore(subscribeNever, isHandheld, () => false);
  /** 이 기기에 카메라가 둘 이상인가. 켠 뒤에야 셀 수 있어(권한 전에는 장치가 가려진다) 그전에는 있다고 본다. */
  const [hasSecondCamera, setHasSecondCamera] = useState(true);
  const canFlipCamera = handheld && hasSecondCamera;

  // 부르는 쪽이 렌더마다 새 객체를 넘겨도 촬영 함수가 바뀌지 않게 치수로 묶는다 — 바뀌면 카운트다운의 1초가 다시 시작한다.
  const slotWidth = slot?.width ?? null;
  const slotHeight = slot?.height ?? null;
  const captureSlot = useMemo(
    () => (slotWidth != null && slotHeight != null ? { width: slotWidth, height: slotHeight } : null),
    [slotWidth, slotHeight],
  );

  /**
   * 카메라에 세로 스트림을 요청할지.
   *
   * **한 컷씩 바뀌는 `captureSlot` 이 아니라 프레임 기준으로 잡는다.** 한 레이아웃 안의
   * 슬롯 넷은 치수가 모두 같아서 방향도 같은데, 매 컷 새로 만들어지는 captureSlot 을
   * startCamera 의 의존성에 넣으면 촬영할 때마다 startCamera 의 정체가 바뀌고
   * 자동 시작 effect 가 매번 다시 돈다. 값은 같은데 재구독만 하는 셈이다.
   */
  const wantsPortraitCapture = useMemo(
    () => (slotWidth != null && slotHeight != null ? slotHeight > slotWidth : true),
    [slotWidth, slotHeight],
  );

  /** 슬롯 가로세로비. 위와 같은 이유로 프레임 기준이라 촬영 중에 바뀌지 않는다. */
  const captureSlotAspect = useMemo(
    () => (slotWidth != null && slotHeight != null ? slotWidth / slotHeight : 1),
    [slotWidth, slotHeight],
  );

  // 카메라 스트림 종료 및 상태 초기화
  const stopStream = useCallback(() => {
    cameraGenerationRef.current += 1;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    // 트랙이 죽으면 촬영기도 못 쓴다. 다음 startCamera 에서 다시 만든다.
    stillCaptureRef.current = null;
    setIsCameraReady(false);
  }, []);

  // 카메라 권한 요청 및 스트림 시작
  const startCamera = useCallback(async (nextFacingMode?: CameraFacingMode) => {
    stopStream();
    const cameraGeneration = cameraGenerationRef.current;
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        reportCameraProblem("unsupported", {
          actions: [{ id: "dismiss", label: "닫기", variant: "secondary" }],
          message:
            "현재 브라우저에서는 카메라를 쓸 수 없어요. 최신 브라우저에서 다시 시도해 주세요.",
          title: "카메라를 사용할 수 없어요",
        });
        return;
      }

      const facingMode = nextFacingMode ?? cameraFacingMode;
      // 전환(방향을 넘겨받음)은 그 방향을 꼭 달라고 한다 — lib/cameraFacing.ts 주석.
      const exactFacing = nextFacingMode != null;

      /*
        해상도는 **슬롯이 요구하는 만큼** 달라고 한다.

        예전에는 방향과 무관하게 늘 가로 1920x1080 을 요청했다. 그런데 촬영본은 슬롯 비율로
        가운데를 잘라 쓰고(capturePhotoToDataUrl), 그 조각을 슬롯 크기로 다시 늘린다
        (lib/fourcutCompose.ts renderSourceForSlot). 그래서 **네 레이아웃 모두 확대**됐다:

          classic  슬롯 1700x1200 ← 캡처 1530x1080   1.11배 확대
          wide     슬롯 2400x1700 ← 캡처 1525x1080   1.57배 확대
          grid     슬롯 1700x2400 ← 캡처  765x1080   2.22배 확대  ← 세로 슬롯에 가로 스트림
          polaroid 슬롯 1700x2400 ← 캡처  765x1080   2.22배 확대

        세로 슬롯이 가장 심하다. 가로 스트림에서 세로 조각을 떼면 폭이 통째로 날아간다.
        그래서 슬롯이 세로면 세로 스트림을 요청한다. 4K 를 받으면 네 경우 모두 확대가
        사라지거나(다운스케일) 1.11배까지 줄어든다.

        `ideal` 이라 지원하지 않는 기기에서는 브라우저가 가장 가까운 값으로 낮춰 준다 —
        요청이 실패하지는 않는다.
      */
      const longEdge = 3840;
      const shortEdge = 2160;

      const requestStream = (exact: boolean) =>
        navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: facingConstraint(facingMode, exact),
            width: { ideal: wantsPortraitCapture ? shortEdge : longEdge },
            height: { ideal: wantsPortraitCapture ? longEdge : shortEdge },
          },
          audio: false,
        });
      let stream: MediaStream;
      try {
        stream = await requestStream(exactFacing);
      } catch (error) {
        // 그 방향 카메라가 없다고 하면(OverconstrainedError) 바람으로 한 번 더 — 아무 카메라라도 켜 둔다.
        if (!exactFacing || (error as { name?: string } | null)?.name !== "OverconstrainedError") throw error;
        stream = await requestStream(false);
      }

      if (cameraGeneration !== cameraGenerationRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;

      /*
        스틸 촬영을 쓸 수 있는지 **여기서 한 번만** 재 본다.
        매 컷 재면 그만큼 셔터가 늦어지고, 기기 성능은 촬영 중에 바뀌지 않는다.
        이득이 없거나 지원하지 않으면 null 이라 아래 촬영이 예전 경로로 간다.
      */
      const track = stream.getVideoTracks()[0];
      if (track) {
        const prepared = await prepareStillCapture(
          track,
          captureSlotAspect,
        );
        if (cameraGeneration !== cameraGenerationRef.current) return;
        stillCaptureRef.current = prepared;
      }

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }

      if (cameraGeneration !== cameraGenerationRef.current) return;
      setIsCameraReady(true);
      // 요청한 방향이 아니라 실제로 켜진 카메라의 방향을 적는다 — 다음 전환과 좌우반전이 이걸 본다.
      setCameraFacingMode(facingFromTrack(track, facingMode));
      void navigator.mediaDevices
        .enumerateDevices?.()
        .then((devices) => {
          if (cameraGeneration !== cameraGenerationRef.current) return;
          setHasSecondCamera(devices.filter((device) => device.kind === "videoinput").length > 1);
        })
        .catch(() => {});
    } catch (err) {
      if (cameraGeneration !== cameraGenerationRef.current) return;
      stopStream();
      console.error(err);
      // 거부(NotAllowedError)와 그 밖의 실패(다른 앱이 카메라를 쥠 — NotReadableError 등)는 할 일이 달라 나눠 알린다.
      const denied = err instanceof DOMException && (err.name === "NotAllowedError" || err.name === "SecurityError");
      reportCameraProblem(denied ? "denied" : "error", {
        actions: [{ id: "dismiss", label: "닫기", variant: "secondary" }],
        message:
          "카메라 접근이 거부됐거나 오류가 났어요. 브라우저 권한을 확인한 뒤 다시 시도해 주세요.",
        title: "카메라 접근이 필요해요",
      });
    }
  }, [cameraFacingMode, wantsPortraitCapture, captureSlotAspect, reportCameraProblem, stopStream]);

  useEffect(() => {
    if (!captureSlot || isCameraReady || autoStartAttemptedRef.current) {
      setIsCheckingCameraPermission(false);
      return;
    }

    let cancelled = false;

    const startIfCameraAlreadyAllowed = async () => {
      if (typeof navigator === "undefined" || !navigator.permissions?.query) {
        if (!cancelled) setIsCheckingCameraPermission(false);
        return;
      }

      try {
        const permission = await navigator.permissions.query({
          name: "camera" as PermissionName,
        });

        if (!cancelled && permission.state === "granted") {
          autoStartAttemptedRef.current = true;
          await startCamera();
        }
      } catch {
        // 권한 API가 카메라 조회를 지원하지 않는 브라우저에서는 수동 버튼 흐름 유지
      } finally {
        if (!cancelled) setIsCheckingCameraPermission(false);
      }
    };

    void startIfCameraAlreadyAllowed();

    return () => {
      cancelled = true;
    };
  }, [captureSlot, isCameraReady, startCamera]);

  // 언마운트 시 정리. 촬영을 멈추는 길은 이것 하나다 — 화면에 중단 버튼도 뒤로가기 단추도 없고, 기기·브라우저의
  // 뒤로가기로 떠날 때 스트림을 닫고 진행 중인 인코딩의 결과를 무효로 만든다(shootGenerationRef 주석).
  useEffect(() => {
    return () => {
      stopStream();
      shootGenerationRef.current += 1;
    };
  }, [stopStream]);

  const playShutterSound = useCallback(() => {
    const audio = shutterAudioRef.current;
    if (!audio) return;
    audio.currentTime = 0;
    audio.play().catch(() => {});
  }, []);

  // 현재 프레임을 캡처. 전면(user) 카메라만 셀피 감각을 위해 좌우반전하고,
  // 후면(environment) 카메라는 반전하지 않는다(간판·텍스트가 뒤집혀 저장되던 버그 수정).
  const capturePhotoToDataUrl = useCallback(async () => {
    if (!videoRef.current || !canvasRef.current) return null;

    const video = videoRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    const videoWidth = video.videoWidth || 480;
    const videoHeight = video.videoHeight || 640;

    const targetWidth = captureSlot?.width ?? videoWidth;
    const targetHeight = captureSlot?.height ?? videoHeight;
    const targetAspect = targetWidth / targetHeight;

    // 셔터음은 그림을 만들기 전에 낸다 — 누른 순간과 소리가 붙어 있어야 한다.
    // 스틸 촬영은 수백 ms 가 걸릴 수 있어서 이 순서가 더 중요해졌다.
    playShutterSound();
    // 소리와 같은 프레임에 진동(apple-design: 시각·소리·촉각은 한 순간에). 셸 밖에서는 아무 일도 없다.
    nativeHaptic("medium");

    /*
      가능하면 **사진 파이프라인**으로 찍는다(ImageCapture.takePhoto).
      영상 프레임보다 크고, 카메라 앱이 쓰는 처리를 그대로 탄다.

      스틸은 프리뷰와 화각이 다를 수 있어서(4:3 사진 vs 16:9 영상) 슬롯 비율로 곧장 자르면
      화면에서 본 적 없는 부분이 결과물에 들어온다. 그래서 프리뷰 화각으로 먼저 맞춘 뒤
      슬롯 비율로 자른다(lib/canvas/captureCrop.ts).

      실패하면 null 이라 그대로 영상 프레임 경로로 내려간다 — 촬영이 실패하지는 않는다.
    */
    let source: CanvasImageSource = video;
    let crop = centerCrop(videoWidth, videoHeight, targetAspect);

    const stillCapture = stillCaptureRef.current;
    if (stillCapture) {
      const bitmap = await takeStillBitmap(stillCapture);
      if (bitmap) {
        source = bitmap;
        crop = cropPhotoToPreviewThenSlot({
          photoWidth: bitmap.width,
          photoHeight: bitmap.height,
          previewAspect: videoWidth / videoHeight,
          slotAspect: targetAspect,
        });
      }
    }

    const { sx, sy, sw, sh } = crop;

    /*
      자른 좌표(sx·sy·sw·sh)는 그대로 두고 **담는 그릇만** 슬롯 크기까지 줄인다.
      화각은 위에서 이미 정했다 — 여기서 바꾸면 화면에서 본 것과 결과물이 달라진다.

      4K 요청과 스틸 촬영을 붙인 뒤로 잘라낸 조각이 6~9MP 까지 나온다. 그 크기 그대로
      담으면 둘이 걸린다.
        - 8장을 data URL 로 세션에 들고 있어야 해서 모바일 메모리와 인코딩 비용이 그만큼 커진다.
        - 비회원이 고른 4장은 localStorage 로 인계되는데(lib/pendingGuestSave.ts), 한도(대개
          5MB)를 넘겨 setPendingGuestSave 가 실패한다. 그러면 로그인 뒤 기록 저장 흐름이
          통째로 사라진다.
      어차피 합성 단계가 슬롯 크기 캔버스에 그리므로(lib/fourcutCompose.ts renderSourceForSlot)
      슬롯을 넘는 화소는 거기서 버려진다. 여기서 미리 버려도 결과물은 같다.

      **슬롯보다 작게는 절대 줄이지 않는다**(`Math.min(1, ...)`). 이 PR 이 해상도를 올린 이유가
      합성 단계의 확대를 없애는 것이었고, 상한을 슬롯 아래로 잡으면 그 확대가 그대로 돌아온다.
      상한은 FRAME_LAYOUTS 에서 온 슬롯 치수(targetWidth·targetHeight)라 레이아웃이 늘거나
      커져도 따라온다 — 숫자를 다시 박지 않는다. lib/photoImport.ts 도 불러온 사진에
      같은 규칙을 쓴다.

      가로·세로 비율을 모두 재는 건 반올림 오차 대비다. crop 은 targetAspect 로 잘려 나와
      두 비가 같아야 하지만, 작은 쪽을 골라 두면 어느 쪽도 슬롯을 넘지 않는다.
      프레임이 없어 captureSlot 이 null 이면 target 이 영상 크기라 배율이 1 이다 — 예전 동작.
    */
    const outputScale = Math.min(1, targetWidth / sw, targetHeight / sh);

    canvas.width = Math.max(1, Math.round(sw * outputScale));
    canvas.height = Math.max(1, Math.round(sh * outputScale));

    ctx.save();
    if (cameraFacingMode === "user") {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    ctx.restore();

    // 기본 보정(켜져 있으면). 화면 미리보기와 같은 셰이더다(lib/beautyGpu.ts). 못 그리면 원본 그대로 담는다.
    if (isCaptureBeautyOn()) applyBeautyToCanvas(canvas);

    // 비트맵은 GPU 메모리를 잡는다. 8 연사면 금세 쌓이므로 그린 뒤 바로 놓아준다.
    if (source !== video && "close" in source) source.close();

    // toDataURL 은 메인 스레드에서 동기로 JPEG 을 인코딩한다. 촬영 한 장에 100ms 대가
    // 통째로 멈춰서, 8 연사 동안 카운트다운과 프리뷰가 눈에 띄게 끊겼다.
    // toBlob 은 인코딩을 브라우저에 맡기고 콜백으로 돌려주므로 그 구간이 사라진다.
    return await new Promise<string | null>((resolve) => {
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            resolve(null);
            return;
          }
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(blob);
        },
        "image/jpeg",
        0.92,
      );
    });
  }, [playShutterSound, captureSlot, cameraFacingMode]);

  // 1샷 종료 처리(사진 추가 + 다음 카운트/종료)
  // state updater 안에서 호출하지 않는다 — 라우팅 같은 사이드 이펙트가 함께 실행되므로
  const finishSingleShot = useCallback(async () => {
  // 카운트다운 타이머와 즉시 촬영 클릭이 같은 샷에 동시에 도달해도 한 번만 처리.
    // 인코딩을 기다리는 동안에도 다른 트리거가 끼어들 수 있으므로 await 전에 선점한다.
    if (lastFinishedShotRef.current >= shotCount) return;
    lastFinishedShotRef.current = shotCount;

    const generation = shootGenerationRef.current;

    // await 를 감싼다. 캡처가 던지면(닫힌 비트맵에 그리기 등) 아래 선점 되돌리기를 통째로
    // 건너뛰어 맨 위 가드가 영원히 막힌다 — 자동은 물론 셔터 버튼까지 죽는다.
    // void 로 부르는 자리라 그 거절은 아무 데도 드러나지 않는다.
    let photoDataUrl: string | null = null;
    try {
      photoDataUrl = await capturePhotoToDataUrl();
    } catch (err) {
      console.error(err);
    }

    // 인코딩 중에 화면을 떠났으면 결과를 버린다. 선점도 되돌리지 않는다 — 떠난 화면이다.
    if (shootGenerationRef.current !== generation) return;

    if (!photoDataUrl) {
      // 인코딩이 실패했으면 이 컷은 아직 안 찍힌 것이다. 선점을 되돌려 다시 시도할 수 있게 한다.
      lastFinishedShotRef.current = shotCount - 1;
      captureFailuresRef.current += 1;

      if (captureFailuresRef.current > MAX_CAPTURE_RETRIES) {
        captureFailuresRef.current = 0;
        isShootingRef.current = false;
        setShooting((s) => ({ isShooting: false, countdown: null, cycle: s.cycle + 1 }));
        setNotice({
          actions: [{ id: "dismiss", label: "닫기", variant: "secondary" }],
          message:
            "사진을 저장하지 못해 촬영을 멈췄어요. 다른 앱을 닫은 뒤 다시 시작해 주세요.",
          title: "촬영을 이어가지 못했어요",
        });
        return;
      }

      // **타이머를 다시 건다.** 되돌리기만 하면 바뀌는 상태가 없어서 카운트다운 effect 가
      // 다시 돌지 않는다(그 effect 는 countdown 이 1 이하면 값을 내리지 않는다).
      // 화면은 "1" 에서 멎고 장수도 그대로라, 사람은 무엇이 잘못됐는지 알 수 없다.
      // 제한 없음이면 다시 셀 것이 없다 — 장수가 그대로니 셔터를 다시 누르면 된다.
      setShooting((s) => ({ ...s, countdown: countdownFor(timerSeconds), cycle: s.cycle + 1 }));
      return;
    }

    captureFailuresRef.current = 0;
    addShotPhoto(photoDataUrl);

    const next = shotCount + 1;

    if (next < MAX_SHOTS) {
      // 다음 컷까지 선택한 간격으로 자동 카운트다운. cycle 을 올려 타이머를 처음부터 다시 돌린다.
      // 제한 없음이면 세지 않고 다음 셔터를 기다린다.
      setShooting((s) => ({ ...s, countdown: countdownFor(timerSeconds), cycle: s.cycle + 1 }));
      return;
    }

    isShootingRef.current = false;
    setShooting((s) => ({ isShooting: false, countdown: null, cycle: s.cycle + 1 }));
    complete();
  }, [shotCount, capturePhotoToDataUrl, addShotPhoto, timerSeconds, setNotice, complete]);

  // 전체 자동 촬영 시작 — 늘 처음(0/8)부터다. 이어 찍는 길은 없다(위 「찍던 사진은 이어 찍지 않는다」).
  const startShooting = useCallback(() => {
    if (!isCameraReady) {
      setNotice({
        actions: [{ id: "dismiss", label: "닫기", variant: "secondary" }],
        message: "촬영을 시작하기 전에 먼저 카메라를 켜 주세요.",
        title: "카메라 준비가 필요해요",
      });
      return;
    }

    // 이미 촬영 중이면 재시작 무시(시작 버튼 더블탭으로 중복 시작되는 것 방지).
    if (isShootingRef.current) return;

    resetShots();
    lastFinishedShotRef.current = -1;
    // 사용자 동작 안에서 오디오를 열어 iOS의 자동 재생 제한에 걸리지 않게 한다.
    const audio = shutterAudioRef.current;
    if (audio) {
      audio.muted = true;
      void audio.play().then(() => { audio.pause(); audio.currentTime = 0; audio.muted = false; }).catch(() => { audio.muted = false; });
    }
    // 지난 촬영에서 실패한 기록은 새 촬영에 들고 오지 않는다.
    captureFailuresRef.current = 0;
    isShootingRef.current = true;
    shootGenerationRef.current += 1;

    // 선택한 간격으로 카운트다운을 돌려 8장을 자동 연속 촬영. 제한 없음이면 이 셔터가 곧 첫 장이다.
    setShooting((s) => ({ isShooting: true, countdown: countdownFor(timerSeconds), cycle: s.cycle + 1 }));
    // 제한 없음이면 이 셔터가 곧 첫 장이다. 여기서 바로 찍지 않고 비운 장수(0)가 반영된 다음 렌더에서 찍는다 —
    // 이 클로저의 finishSingleShot 은 지난 촬영의 장수를 들고 있어, 다시 시작할 때 그 장수로 선점해 셔터가 막혔다.
    if (timerSeconds === MANUAL_TIMER) manualFirstShotRef.current = true;
  }, [isCameraReady, resetShots, setNotice, timerSeconds]);

  useEffect(() => {
    if (!manualFirstShotRef.current || !shooting.isShooting || shotCount !== 0) return;
    manualFirstShotRef.current = false;
    void finishSingleShot();
  }, [shooting.isShooting, shotCount, finishSingleShot]);

  /*
    찍는 도중에 화면을 떠나면(앱 전환·화면 잠금·카메라가 끊김) 촬영을 멈추고 찍은 사진을 비운다 — 돌아오면 0/8 부터 다시
    찍는다(2026-11-15 「도중에 나가면 새로 찍어야지」). 예전에는 찍은 컷을 두고 남은 컷부터 「이어서 찍기」로 이었다.
  */
  useEffect(() => {
    const pause = () => {
      isShootingRef.current = false;
      shootGenerationRef.current += 1;
      setShooting((s) => ({ isShooting: false, countdown: null, cycle: s.cycle + 1 }));
      stopStream();
      resetShots();
    };
    const onVisibility = () => { if (document.visibilityState === "hidden") pause(); };
    const track = streamRef.current?.getVideoTracks()[0];
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", pause);
    track?.addEventListener("ended", pause);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", pause);
      track?.removeEventListener("ended", pause);
    };
  }, [isCameraReady, stopStream, resetShots]);

  useEffect(() => {
    if (!shooting.isShooting || !navigator.wakeLock || document.visibilityState !== "visible") return;
    let cancelled = false;
    let lock: WakeLockSentinel | null = null;
    void navigator.wakeLock.request("screen").then((value) => {
      if (cancelled) void value.release();
      else lock = value;
    }).catch(() => {});
    return () => { cancelled = true; void lock?.release(); };
  }, [shooting.isShooting]);

  // 카운트다운 타이머
  useEffect(() => {
    if (!shooting.isShooting) return;
    if (shooting.countdown === null) return;

    const timer = window.setTimeout(() => {
      // 이 effect는 isShooting/countdown 변경마다 재실행되므로 closure 값이 최신
      if (shooting.countdown !== null && shooting.countdown <= 1) {
        void finishSingleShot();
        return;
      }

      setShooting((prev) => {
        if (!prev.isShooting || prev.countdown === null) return prev;
        return { ...prev, countdown: prev.countdown - 1 };
      });
    }, 1000);

    return () => window.clearTimeout(timer);
    // cycle 이 의존성에 있어야 촬영 직후 **같은 초로 되돌아가는 경우에도** 1초가 새로 시작한다.
  }, [shooting.isShooting, shooting.countdown, shooting.cycle, finishSingleShot]);

  const handleShootNow = useCallback(() => {
    if (!shooting.isShooting || !isCameraReady) return;
    void finishSingleShot();
  }, [shooting.isShooting, isCameraReady, finishSingleShot]);

  const switchCamera = useCallback(async () => {
    if (!canFlipCamera) return;
    const nextFacingMode =
      cameraFacingMode === "user" ? "environment" : "user";
    setIsSwitchingCamera(true);
    try {
      await startCamera(nextFacingMode);
    } finally {
      setIsSwitchingCamera(false);
    }
  }, [cameraFacingMode, canFlipCamera, startCamera]);

  return {
    videoRef,
    canvasRef,
    shutterAudioRef,

    isCameraReady,
    isCheckingCameraPermission,
    isSwitchingCamera,
    isShooting: shooting.isShooting,
    countdown: shooting.countdown,
    shotCount,
    cameraFacingMode,
    canFlipCamera,

    timerSeconds,
    setTimerSeconds,

    startCamera,
    startShooting,
    handleShootNow,
    switchCamera,

    MAX_SHOTS,
    TIMER_OPTIONS,
  };
}

export type ShootingCamera = ReturnType<typeof useShootingCamera>;
