"use client";

import { useMemo, useSyncExternalStore } from "react";
import { ChevronLeft, Sparkles, SwitchCamera, Timer } from "lucide-react";
import { isNativeShell } from "@/lib/nativeBridge";
import { useDarkStage } from "@/hooks/useDarkStage";
import { useRotatableScreen } from "@/hooks/useRotatableScreen";
import { useStageFit } from "@/hooks/useStageFit";
import { MANUAL_TIMER, type CaptureSlot, type ShootingCamera } from "@/components/capture/useShootingCamera";
import { BeautyPreview } from "@/components/capture/BeautyPreview";
import { setCaptureBeauty, useCaptureBeauty } from "@/lib/captureBeauty";

const subscribeNever = () => () => undefined;

/** 화면이 쓰는 훅 값. Studio 미리보기는 카메라 없이 이 값을 직접 만든다. */
export type CaptureScreenFlow = Pick<
  ShootingCamera,
  | "videoRef"
  | "canvasRef"
  | "shutterAudioRef"
  | "isCameraReady"
  | "isCheckingCameraPermission"
  | "isShooting"
  | "countdown"
  | "shotCount"
  | "timerSeconds"
  | "setTimerSeconds"
  | "startCamera"
  | "startShooting"
  | "handleShootNow"
  | "switchCamera"
  | "canFlipCamera"
  | "cameraFacingMode"
  | "MAX_SHOTS"
  | "TIMER_OPTIONS"
>;

/**
 * 촬영 화면 — 개인 촬영(/create/capture), 행사 참가(/e/{slug}), 부스(/booth)가 같은 화면이다(2026-11-30 「둘을 완벽하게
 * 동일한걸로 해」). 예전에는 행사·부스가 따로 그린 화면으로 4장을 찍었고, 멈추기·칸 다시 찍기·고정 간격이 있었다.
 *
 * 다른 것은 셋뿐이다.
 *  - `size="booth"`: 멀리서 보고 누르는 큰 화면이라 숫자·간격 칩·셔터만 키운다. 배치와 동작은 같다.
 *  - `embedded`: 행사 화면 안에 띄운다 — 행사 화면 위를 덮고(fixed), 문서의 main 은 행사 쪽이 이미 가졌다.
 *  - `leave`: 행사·부스는 촬영 단계를 주소로 나누지 않아 기기의 뒤로가기가 행사를 통째로 떠난다. 그래서 앞 단계로
 *    돌아가는 단추를 장수 옆에 둔다. 개인 촬영은 뒤로가기가 프레임 고르기로 돌아간다(단추 없음).
 */
export function CaptureScreen({
  flow,
  slot,
  size = "phone",
  embedded = false,
  leave,
  stillSrc,
}: {
  flow: CaptureScreenFlow;
  slot: CaptureSlot | null;
  size?: "phone" | "booth";
  embedded?: boolean;
  leave?: { label: string; onClick: () => void } | null;
  /** Studio 미리보기: 카메라 대신 이 사진을 프리뷰에 깐다. */
  stillSrc?: string;
}) {
  const {
    videoRef,
    canvasRef,
    shutterAudioRef,
    isCameraReady,
    isCheckingCameraPermission,
    isShooting,
    countdown,
    shotCount,
    timerSeconds,
    setTimerSeconds,
    startCamera,
    startShooting,
    handleShootNow,
    switchCamera,
    canFlipCamera,
    cameraFacingMode,
    MAX_SHOTS,
    TIMER_OPTIONS,
  } = flow;
  const booth = size === "booth";
  const manual = timerSeconds === MANUAL_TIMER;
  // 기본 보정(2026-12-03). 켜져 있으면 미리보기가 보정한 화면이고 셔터도 같은 보정으로 담는다(lib/beautyGpu.ts).
  const beauty = useCaptureBeauty();

  // 앱 셸 안인지는 클라이언트에서만 알 수 있다. 서버 스냅샷은 false 로 두어 하이드레이션이 어긋나지 않게 한다.
  const inShell = useSyncExternalStore(subscribeNever, isNativeShell, () => false);

  // 뷰파인더는 테마와 무관하게 검다(DESIGN.md 「테마 정책」의 예외 하나). 상태바도 그동안 다크.
  useDarkStage();
  // 앱에서도 이 화면만은 기기를 돌리는 대로 돈다 — 가로로 찍는 사람이 많다(아래 가로 배치).
  useRotatableScreen();

  /*
    예전에는 `aspectRatio` 에 `height:100%` 와 `maxWidth:100%` 를 같이 걸었다. 높이가
    고정된 상태에서 가로가 상한에 걸리면 두 축이 모두 확정돼 `aspect-ratio` 가 무시된다.
    실측으로 세로 4컷(슬롯 1700×1200, 가로 1.42)이 422×528(세로 0.80)로 그려졌다 —
    프리뷰는 세로로 긴 화면을 보여 주는데 촬영은 같은 영상을 슬롯 비율로 가운데 잘라
    저장하니, 본 것과 찍힌 것이 서로 다른 그림이 됐다.

    그래서 두 축을 CSS 에 맡기지 않고 컨테이너 실측값으로 한 번에 계산한다.
    이제 프리뷰의 잘림과 저장본의 잘림이 같은 사각형이다.
  */
  // 매 렌더마다 새 객체를 넘기면 useStageFit 의 메모가 계속 깨진다.
  const slotWidth = slot?.width ?? null;
  const slotHeight = slot?.height ?? null;
  const stageBase = useMemo(
    () => (slotWidth != null && slotHeight != null ? { width: slotWidth, height: slotHeight } : null),
    [slotWidth, slotHeight],
  );
  const {
    containerRef: stageRef,
    viewW,
    viewH,
    ready: stageReady,
  } = useStageFit(stageBase, { fitToContainerHeight: true });

  /*
    카운트다운은 프리뷰 정중앙에 떠 있다(2026-11-15 「타이머는 사진 위에 떠 있어도 되지 않을까, 카메라 정중앙에 방해가
    안 되는 수준으로」). 가리지 않게 작고 옅게 둔다 — 프리뷰 짧은 변의 22%(40~96px), 흰색 80%에 옅은 그림자 하나.
    부스는 멀리서 본다 — 짧은 변의 30%(64~240px).
  */
  const shortEdge = Math.min(viewW, viewH);
  const countSize = stageReady
    ? booth
      ? Math.max(64, Math.min(240, Math.round(shortEdge * 0.3)))
      : Math.max(40, Math.min(96, Math.round(shortEdge * 0.22)))
    : booth
      ? 120
      : 56;

  const Root = embedded ? "div" : "main";
  const Heading = embedded ? "h2" : "h1";

  return (
    /*
      촬영 화면은 스크롤하지 않는다. 프리뷰와 셔터가 한 화면에 같이 보여야 하는데,
      390×844 폰에서 셔터가 화면 아래 186px 지점에 있었다(실측). 자기 얼굴을 보면서
      셔터를 누를 수가 없었다. 높이를 뷰포트에 묶고 남는 공간을 프리뷰가 가져간다.

      화면 전체가 뷰파인더다. 검은 면 하나로 두면 남는 공간이 카메라의 어두운 면이 된다 — 카메라 앱이 그렇다.
      테마와 무관하게 어둡다(hc-stage-dark): 밝은 면 위의 프리뷰는 액자처럼 보이고, 셔터와 숫자가 사진보다 밝아진다.

      자리는 격자 하나가 바꾼다(2026-11-15 「회전에 따라 옆으로 들면 그거에 맞춰서 넓어질 수도 있어야 해」).
        - 세로(기본): 위에서부터 장수 · 프리뷰 · 간격 칩 · 셔터. 프리뷰는 남는 칸의 **가운데**다.
          컴퓨터·노트북은 창이 가로로 길어도 늘 이 배치다. 넓은 화면은 폭을 max-w-2xl 까지 쓴다(부스는 max-w-5xl).
        - 옆(touch-landscape — 터치 기기를 옆으로 든 때, globals.css): 프리뷰가 왼쪽 전체 높이를 쓰고, 오른쪽 한 줄에
          장수(위) · 셔터(가운데) · 간격 칩(아래). 오른쪽 줄은 폭을 고정해 카메라를 켜 「카메라 켜기」가 셔터로 바뀌어도
          프리뷰 크기가 그대로다.
    */
    <Root
      className={`hc-stage-dark flex h-dvh flex-col overflow-hidden bg-(--background) px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-[max(0.75rem,env(safe-area-inset-top))] text-(--hc-text) touch-landscape:pl-[max(1rem,env(safe-area-inset-left))] touch-landscape:pr-[max(1rem,env(safe-area-inset-right))] ${embedded ? "fixed inset-0 z-30" : ""}`}
    >
      <audio
        ref={shutterAudioRef}
        src="/shutter.mp3"
        preload="auto"
        className="hidden"
      />
      <div
        className={`mx-auto grid min-h-0 w-full flex-1 grid-cols-1 grid-rows-[auto_minmax(0,1fr)_auto_auto] gap-3 [grid-template-areas:'count'_'stage'_'chips'_'shutter'] touch-landscape:grid-rows-[auto_minmax(0,1fr)_auto_minmax(0,1fr)_auto] touch-landscape:gap-x-4 touch-landscape:gap-y-0 touch-landscape:[grid-template-areas:'stage_count'_'stage_.'_'stage_shutter'_'stage_.'_'stage_chips'] ${
          booth
            ? "max-w-5xl touch-landscape:max-w-none touch-landscape:grid-cols-[minmax(0,1fr)_15rem]"
            : "max-w-md md:max-w-2xl touch-landscape:max-w-5xl touch-landscape:grid-cols-[minmax(0,1fr)_10rem]"
        }`}
      >
        {/* 제목은 보조기술에만 둔다. 찍기 시작하면 다 찍을 때까지 이 화면이다. */}
        <Heading className="sr-only">사진 촬영</Heading>

        {/*
          찍은 장수는 숫자 하나 — 「3/8」(2026-11-15). 필름 카메라의 컷 카운터처럼.
          숫자는 라임을 쓰지 않는다 — 이 화면의 라임은 셔터 하나다.
          앞 단계로 돌아가는 단추(행사·부스)는 세로 배치에서 왼쪽 끝, 옆 배치에서 장수 위에 선다.
        */}
        <div className="relative flex flex-col items-center justify-center gap-2 [grid-area:count] min-h-11">
          {leave ? (
            <button
              type="button"
              onClick={leave.onClick}
              className={`absolute left-0 top-1/2 flex h-11 -translate-y-1/2 items-center gap-1 rounded-full pr-3 font-semibold text-(--hc-muted) touch-landscape:static touch-landscape:translate-y-0 ${booth ? "text-[clamp(1rem,2.2vmin,1.25rem)]" : "text-[14px]"}`}
            >
              <ChevronLeft aria-hidden className="size-5" />
              {leave.label}
            </button>
          ) : null}
          <p
            role="img"
            aria-label={`${MAX_SHOTS}컷 중 ${shotCount}컷 촬영됨`}
            className={`text-center font-mono font-bold tabular-nums ${booth ? "text-[clamp(1.5rem,4vmin,2.5rem)]" : "text-[18px]"}`}
          >
            {shotCount}
            <span className="text-(--hc-muted)">/{MAX_SHOTS}</span>
          </p>
        </div>

        {/* 카메라 무대 — 프레임 없이, 선택한 프레임 슬롯과 같은 비율의 프리뷰만 보여준다. */}
        <div
          ref={stageRef}
          className="relative flex min-h-0 min-w-0 items-center justify-center [grid-area:stage]"
        >
          <canvas ref={canvasRef} className="hidden" />

          {slot ? (
            <div
              className="relative overflow-hidden rounded-xl bg-black shadow-[0_18px_40px_rgba(0,0,0,0.5)]"
              /*
                실측한 컨테이너에 슬롯 비율을 그대로 넣은 크기다. 여기 보이는 사각형이
                곧 저장되는 사각형이다.

                첫 페인트(측정 전)에는 aspectRatio 로만 잡아 둔다. 가로를 기준으로 두므로
                이 순간에도 비율은 맞고, 세로가 넘칠 수 있는 구간만 측정 후 줄어든다.
              */
              style={
                stageReady
                  ? { width: viewW, height: viewH }
                  : {
                      width: "100%",
                      aspectRatio: `${slot.width} / ${slot.height}`,
                    }
              }
            >
              {stillSrc ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={stillSrc} alt="" className="absolute inset-0 h-full w-full object-cover" />
              ) : (
                /* 라이브 카메라 — 촬영 결과물과 같은 center-crop(object-cover)으로 슬롯 비율을 채운다.
                   전면(user) 카메라만 좌우반전(셀피 감각), 후면은 그대로. */
                <>
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className={`absolute inset-0 h-full w-full object-cover ${
                      cameraFacingMode === "user" ? "scale-x-[-1]" : ""
                    }`}
                  />
                  {/* 보정을 켜면 같은 자리·같은 자르기·같은 반전으로 보정한 화면을 덮는다. 영상은 그 아래에서 계속 돈다. */}
                  {beauty.on ? (
                    <BeautyPreview
                      videoRef={videoRef}
                      className={`absolute inset-0 h-full w-full object-cover ${
                        cameraFacingMode === "user" ? "scale-x-[-1]" : ""
                      }`}
                    />
                  ) : null}
                </>
              )}

              {/*
                프리뷰 위에 얹는 것은 셋뿐이다 — 카메라가 꺼져 있을 때의 안내, 카운트다운, 찍힌 순간의 플래시.
                간격 칩과 셔터는 얼굴 위가 아니라 프리뷰 밖에 있다.
              */}
              {!isCameraReady ? (
                <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/80 px-6 text-center">
                  <p className={`font-semibold leading-[1.6] text-white ${booth ? "text-[clamp(1rem,2.4vmin,1.5rem)]" : "text-[13px]"}`}>
                    {isCheckingCameraPermission ? (
                      "카메라를 준비하고 있어요…"
                    ) : (
                      <>
                        카메라를 켜면 여기에 화면이 보여요.
                        <br />
                        <span className="font-normal text-white/70">
                          {inShell
                            ? "앱이 카메라 사용을 물어보면 허용해 주세요."
                            : "브라우저가 카메라 사용을 물어보면 허용해 주세요."}
                        </span>
                      </>
                    )}
                  </p>
                </div>
              ) : null}

              {/*
                매 초 key 를 바꿔 숫자가 바뀔 때마다 살짝 튀어 오른다(hc-count-tick, 모션을 끈 기기에서는 멈춘다).
                key 에 접두사를 붙인다 — 아래 플래시도 같은 부모 안에서 숫자(shotCount) key 를 쓴다. 둘 다 숫자면 3초 간격에서
                셔터로 3번째 컷을 찍는 순간 둘 다 key 3 이 되어 React 가 지난 숫자를 지우지 못하고 새 숫자와 겹쳐 남겼다(2026-11-30).
              */}
              {isShooting && countdown != null ? (
                <span
                  key={`count-${countdown}`}
                  aria-hidden
                  className="hc-count-tick pointer-events-none absolute inset-0 z-10 grid place-items-center font-bold leading-none tabular-nums text-white/80 [text-shadow:0_2px_18px_rgba(0,0,0,0.35)]"
                  style={{ fontSize: countSize }}
                >
                  {countdown}
                </span>
              ) : null}

              {/* 찍힌 순간의 플래시. 컷마다 새로 재생하려고 shotCount 로 키를 준다. */}
              {shotCount > 0 ? (
                <span
                  key={`flash-${shotCount}`}
                  aria-hidden
                  className="hc-capture-flash pointer-events-none absolute inset-0 z-20 bg-white"
                />
              ) : null}
            </div>
          ) : (
            <div className="flex h-full w-full items-center justify-center rounded-xl border border-(--hc-border) bg-black text-[11px] text-(--hc-muted)">
              프레임을 먼저 선택해 주세요
            </div>
          )}
        </div>

        {/*
          간격 칩(3·5·8초·제한 없음)은 찍기 전에만 보인다(2026-11-15 「찍는 와중에는 시간 고르는 거 안 보이게 하라고」). 찍는 동안은
          자리를 그대로 둔 채 숨긴다(invisible) — 칸이 사라지면 프리뷰가 커졌다 작아졌다 한다. 옆 배치에서는 오른쪽 줄
          맨 아래라 폭이 좁아 시계 아이콘을 뺀다.
        */}
        <div
          aria-hidden={isShooting || undefined}
          className={`flex items-center justify-center gap-2 [grid-area:chips] touch-landscape:gap-1.5 ${booth ? "h-20" : "h-14"} ${isShooting ? "invisible" : ""}`}
        >
          {TIMER_OPTIONS.map((seconds) => {
            const active = timerSeconds === seconds;
            const isManual = seconds === MANUAL_TIMER;
            return (
              <button
                key={seconds}
                type="button"
                onClick={() => setTimerSeconds(seconds)}
                aria-pressed={active}
                aria-label={isManual ? "타이머 없이 셔터로 찍기" : `${seconds}초 간격`}
                className={`inline-flex items-center justify-center gap-1 rounded-full font-semibold tabular-nums transition ${
                  booth ? "h-16 min-w-16 px-6 text-[18px] touch-landscape:px-4" : "h-11 min-w-11 px-4 text-[13px] touch-landscape:px-3"
                } ${
                  active
                    ? "bg-(--hc-text) text-(--background)"
                    : "bg-transparent text-(--hc-text) ring-1 ring-(--hc-stage-line)"
                }`}
              >
                {isManual ? (
                  "제한 없음"
                ) : (
                  <>
                    <Timer aria-hidden className={`touch-landscape:hidden ${booth ? "size-5" : "h-3.5 w-3.5"}`} />
                    {seconds}s
                  </>
                )}
              </button>
            );
          })}
        </div>

        {/*
          보조기술에는 매초가 아니라 **컷마다 한 번** 알린다. 매초 읽으면 TTS 지연 때문에
          3초 간격에서 "일" 이 셔터 뒤에 읽힌다 — 도움이 아니라 방해다.
        */}
        <p aria-live="polite" className="sr-only">
          {isShooting
            ? manual
              ? `${shotCount + 1}번째 컷, 셔터를 눌러 찍어요`
              : `${shotCount + 1}번째 컷, ${timerSeconds}초 뒤 촬영`
            : ""}
        </p>

        {/*
          셔터 자리. 가운데 자리 하나가 **카메라 켜기 → 셔터**로 바뀐다. 켜고 → 찍는 이어지는 한 동작이라
          같은 자리여야 한다(apple-design 공간 일관성).

          카메라가 켜지면 그 자리는 끝까지 **같은 셔터**다(2026-11-09). 셔터가 하는 일은 둘이다 — 시작 · 지금 한 컷(#404).
          찍던 사진을 이어 찍는 길은 없다 — 도중에 떠나면 찍은 사진을 비우고 0/8 부터 다시다(useShootingCamera).
          다 찍은 채로는 이 화면에 머물지 않는다 — 고르기로 넘어간다. 다시 찍는 길은 고르기의 「다시 찍기」다.

          중단 버튼은 두지 않는다 — 찍기 시작하면 다 찍을 때까지다. 카메라 전환도 찍기 전에만 둔다(2026-11-15).
          전환은 아이콘만이고 따로 떠 있어서, 있든 없든 셔터는 제자리다 — 세로 배치에서는 셔터 왼쪽, 옆 배치에서는 셔터 아래 빈자리.
        */}
        <div className={`relative flex items-center justify-center [grid-area:shutter] ${booth ? "h-32" : "h-22 [@media(max-height:700px)]:h-18"}`}>
          {canFlipCamera && !isShooting && shotCount === 0 ? (
            <button
              type="button"
              onClick={() => void switchCamera()}
              aria-label="카메라 전환"
              title="카메라 전환"
              className="hc-button-icon absolute left-0 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full border touch-landscape:left-1/2 touch-landscape:top-full touch-landscape:mt-4 touch-landscape:-translate-x-1/2 touch-landscape:translate-y-0"
            >
              <SwitchCamera className="h-5 w-5" />
            </button>
          ) : null}

          {/*
            기본 보정 켬/끔. 카메라 전환의 맞은편(세로 배치는 셔터 오른쪽, 옆 배치는 셔터 위)이고, 전환처럼 찍기 전에만 둔다 —
            한 번의 촬영 안에서 보정이 섞이지 않게. 이 기기가 보정을 못 그리면 단추도 없다.
          */}
          {beauty.supported && !stillSrc && !isShooting && shotCount === 0 ? (
            <button
              type="button"
              onClick={() => setCaptureBeauty(!beauty.on)}
              aria-pressed={beauty.on}
              aria-label="기본 보정"
              title={beauty.on ? "기본 보정 켜짐" : "기본 보정 꺼짐"}
              className={`absolute right-0 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full border touch-landscape:left-1/2 touch-landscape:right-auto touch-landscape:top-auto touch-landscape:bottom-full touch-landscape:mb-4 touch-landscape:-translate-x-1/2 touch-landscape:translate-y-0 ${
                beauty.on ? "border-(--hc-text) bg-(--hc-text) text-(--background)" : "hc-button-icon"
              }`}
            >
              <Sparkles className="h-5 w-5" />
            </button>
          ) : null}

          {isShooting || isCameraReady ? (
            <button
              type="button"
              onClick={isShooting ? handleShootNow : startShooting}
              // 모양은 하나지만 하는 일은 상황마다 다르다. 화면에 글자가 없으니 보조기술에는 그 일을 말한다.
              aria-label={manual ? "찍기" : isShooting ? "바로 찍기" : "찍기 시작"}
              // 셔터는 손가락이 닿는 순간 눌려야 한다(apple-design §1). 눌림은 물리 피드백이라 살짝 줄어든다.
              className={`grid place-items-center rounded-full border-(--hc-text) transition active:scale-[0.96] ${
                booth ? "h-28 w-28 border-6" : "h-18 w-18 border-4 [@media(max-height:700px)]:h-15 [@media(max-height:700px)]:w-15"
              }`}
            >
              <span
                className={`rounded-full bg-(--hc-primary) ${
                  booth ? "h-22 w-22" : "h-13.5 w-13.5 [@media(max-height:700px)]:h-11 [@media(max-height:700px)]:w-11"
                }`}
              />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void startCamera()}
              disabled={isCheckingCameraPermission}
              className={`hc-button-primary inline-flex items-center rounded-full font-extrabold disabled:cursor-not-allowed disabled:opacity-40 ${
                booth ? "h-16 px-10 text-[18px]" : "h-12 px-8 text-[15px]"
              }`}
            >
              카메라 켜기
            </button>
          )}
        </div>
      </div>
    </Root>
  );
}
