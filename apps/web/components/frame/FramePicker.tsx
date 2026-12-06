"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { Check } from "lucide-react";
import { DEMO_PHOTOS } from "@/constants/demoPhotos";
import { FRAME_CONFIGS, type FrameId } from "@/constants/frames";
import { FramePreview } from "@/components/frame/FramePreview";
import { DEFAULT_FRAME_BACKGROUND_COLOR } from "@/lib/themeBackground";
import { Sentences } from "@/components/ui/Sentences";

type FramePickerLayoutMode = "carousel" | "grid";

/**
 * 프린트 종이 색. 예시 사진을 넣은 실물처럼 보여 준다 — 빈 칸만 보면 무엇이 나오는지 그려지지 않는다.
 * 고른 뒤의 기본 테두리 색과 같은 값이다 — 카드에서 본 그대로 사진 고르기·결과물에 나온다(2026-11-15).
 */

/** 손을 뗀 뒤 이만큼 움직임이 없으면 가운데 온 카드를 고른 것으로 친다. */
const SWIPE_SETTLE_MS = 120;

type FramePickerProps = {
  selectedFrameId: FrameId | null;
  onChangeSelected: (id: FrameId) => void;
};

/**
 * 컷 구성 고르기.
 *
 * 폰은 가운데 큰 카드 + 양옆이 살짝 보이는 캐러셀이다. 옆으로 밀면 가운데 온 카드가 곧 선택이다 — 예전에는 민 뒤에
 * 다시 눌러야 골라졌고, 가운데 보이는 것과 실제 선택이 달랐다. 눌러도 되고 방향키도 된다. 넓은 화면은 네 장을 한눈에 놓는다.
 */
export function FramePicker({ selectedFrameId, onChangeSelected }: FramePickerProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef(new Map<FrameId, HTMLButtonElement>());
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const firstCenter = useRef(true);
  /*
    밀고 있는 동안 가운데 온 카드. 고르기는 손을 떼고 멈춘 뒤에 하지만(SWIPE_SETTLE_MS), 진하게·크게 보이는 것과 점은
    이것을 따라 밀면서 바로 바뀐다 — 예전에는 멈춘 뒤에야 바뀌어 넘어간 다음 한 박자 늦게 색이 변했다(2026-12-05).
    `during` 은 밀기 시작할 때의 선택이다. 선택이 바뀌면(멈춰서 골랐거나 저장한 프레임을 눌렀거나) 낡은 값이라 버린다.
  */
  const [centered, setCentered] = useState<{ id: FrameId; during: FrameId | null } | null>(null);
  const shownFrameId = centered && centered.during === selectedFrameId ? centered.id : selectedFrameId;

  // 선택이 바뀌면 그 카드를 가운데로 데려온다(저장한 프레임을 골라 컷 구성이 바뀐 경우 포함).
  useEffect(() => {
    const scroller = scrollerRef.current;
    const card = selectedFrameId ? cardRefs.current.get(selectedFrameId) : null;
    if (!scroller || !card || !scroller.clientWidth) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    scroller.scrollTo?.({
      left: card.offsetLeft - (scroller.clientWidth - card.offsetWidth) / 2,
      behavior: firstCenter.current || reduced ? "auto" : "smooth",
    });
    firstCenter.current = false;
  }, [selectedFrameId]);

  useEffect(
    () => () => {
      if (settleTimer.current) clearTimeout(settleTimer.current);
    },
    [],
  );

  /** 지금 가운데에 가장 가까운 카드. */
  const nearestToCenter = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return null;
    const center = scroller.scrollLeft + scroller.clientWidth / 2;
    let nearest: FrameId | null = null;
    let nearestDistance = Infinity;
    cardRefs.current.forEach((card, id) => {
      const distance = Math.abs(card.offsetLeft + card.offsetWidth / 2 - center);
      if (distance < nearestDistance) {
        nearest = id;
        nearestDistance = distance;
      }
    });
    return nearest as FrameId | null;
  }, []);

  const handleScroll = useCallback(() => {
    const now = nearestToCenter();
    if (now) {
      setCentered((current) =>
        current?.id === now && current.during === selectedFrameId ? current : { id: now, during: selectedFrameId },
      );
    }
    if (settleTimer.current) clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => {
      const nearest = nearestToCenter();
      if (nearest && nearest !== selectedFrameId) onChangeSelected(nearest);
    }, SWIPE_SETTLE_MS);
  }, [nearestToCenter, onChangeSelected, selectedFrameId]);

  const handleArrowKeys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const index = FRAME_CONFIGS.findIndex((frame) => frame.id === selectedFrameId);
    const next = FRAME_CONFIGS[index + (event.key === "ArrowRight" ? 1 : -1)];
    if (!next) return;
    event.preventDefault();
    onChangeSelected(next.id);
    cardRefs.current.get(next.id)?.focus({ preventScroll: true });
  };

  return (
    <section aria-label="컷 구성" className="flex flex-col gap-3">
      <div className="hidden grid-cols-2 gap-4 md:grid lg:grid-cols-4">
        {FRAME_CONFIGS.map((frame) => (
          <FramePickerCard
            key={frame.id}
            frameId={frame.id}
            frameName={frame.name}
            selected={frame.id === selectedFrameId}
            onClick={() => onChangeSelected(frame.id)}
          />
        ))}
      </div>

      <div className="md:hidden">
        <div
          ref={scrollerRef}
          onScroll={handleScroll}
          onKeyDown={handleArrowKeys}
          className="relative -mx-4 flex snap-x snap-mandatory overflow-x-auto py-2 scrollbar-none [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
          // 첫 카드와 끝 카드도 가운데 올 수 있게 양옆을 비운다.
          style={{ paddingInline: "calc((100% - min(68vw, 280px)) / 2)" }}
        >
          {FRAME_CONFIGS.map((frame) => (
            <FramePickerCard
              key={frame.id}
              ref={(node) => {
                if (node) cardRefs.current.set(frame.id, node);
                else cardRefs.current.delete(frame.id);
              }}
              frameId={frame.id}
              frameName={frame.name}
              selected={frame.id === shownFrameId}
              onClick={() => onChangeSelected(frame.id)}
              mode="carousel"
            />
          ))}
        </div>
        {/* 지금 몇 번째인지. 선택은 카드의 aria-pressed 가 이미 말한다. */}
        <div aria-hidden className="mt-1 flex justify-center gap-1.5">
          {FRAME_CONFIGS.map((frame) => (
            <span
              key={frame.id}
              className={`size-1.5 rounded-full transition-colors ${frame.id === shownFrameId ? "bg-(--hc-text)" : "bg-(--hc-border-strong)"}`}
            />
          ))}
        </div>
      </div>
    </section>
  );
}

/**
 * 고른 프레임으로 넘어가는 주 버튼. 폰에서는 화면 아래에 붙는다 — 저장한 프레임 목록이 길어도 엄지가 닿는 곳에 있다.
 * 흐름의 맨 끝에 놓아야 아래에 붙는다(FrameChooser).
 */
export function FramePickerConfirm({
  onConfirm,
  confirmDisabled = false,
  confirmLabel = "선택한 프레임으로 진행하기",
  notice,
  busy = false,
}: {
  onConfirm: () => void;
  confirmDisabled?: boolean;
  confirmLabel?: string;
  /** 넘어갈 수 없는 까닭(촬영 전 확인 — 저장한 프레임·사진 불러오기의 회원 확인, app/create). 단추 바로 위 한 줄이다. */
  notice?: string | null;
  /** 넘어가기 전에 확인하는 중 — 단추가 「확인 중…」으로 잠긴다. */
  busy?: boolean;
}) {
  return (
    <div className="sticky bottom-0 z-20 -mx-4 mt-auto bg-linear-to-t from-(--background) from-70% to-transparent px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-6 md:static md:mx-0 md:flex md:flex-col md:items-end md:bg-none md:p-0">
      {notice ? (
        <p role="alert" className="mb-3 text-center text-[13px] leading-[1.6] text-(--hc-danger) md:text-right">
          <Sentences text={notice} />
        </p>
      ) : null}
      <button
        type="button"
        disabled={confirmDisabled || busy}
        onClick={onConfirm}
        className="hc-button-primary inline-flex h-14 w-full items-center justify-center rounded-full px-5 text-[16px] font-extrabold disabled:cursor-not-allowed disabled:opacity-50 md:h-12 md:w-auto md:min-w-50 md:px-6 md:text-[15px]"
      >
        {busy ? "확인 중…" : confirmLabel}
      </button>
    </div>
  );
}

function FramePickerCard({
  ref,
  frameId,
  frameName,
  selected,
  onClick,
  mode = "grid",
}: {
  ref?: Ref<HTMLButtonElement>;
  frameId: FrameId;
  frameName: string;
  selected: boolean;
  onClick: () => void;
  mode?: FramePickerLayoutMode;
}) {
  const carousel = mode === "carousel";
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      // 이름은 화면에 쓰지 않고 읽기 프로그램에만 준다(2026-12-04 「세로 4컷·가로 4컷… 이름이 꼭 있어야 할까」).
      // 미리보기 모양이 곧 이름이라 글자가 같은 말을 한 번 더 했다.
      aria-label={frameName}
      className={[
        "group relative flex touch-manipulation flex-col items-center gap-3 text-center",
        carousel
          ? `w-[min(68vw,280px)] shrink-0 snap-center transition-[opacity,transform] duration-200 ${selected ? "" : "scale-90 opacity-55"}`
          : `w-full rounded-[20px] border p-4 transition-colors ${
              selected
                ? "border-(--hc-primary-line) bg-(--hc-surface-highlight) shadow-[0_0_0_1px_var(--hc-primary-line)]"
                : "border-(--hc-border) bg-(--hc-surface) hover:border-(--hc-border-strong)"
            }`,
      ].join(" ")}
    >
      {/* 칸 높이를 고정한다 — 세로 긴 띠와 가로 사진이 섞여도 카드 아래 끝이 같은 줄에 온다. */}
      <div className={`flex size-full items-center justify-center drop-shadow-xl ${carousel ? "h-[min(50svh,440px)]" : "h-64"}`}>
        {/* 폭이 정해진 상자여야 가로 프레임(폭 기준)도 제 크기로 그려진다. 종이에 선을 두르지 않는다. */}
        <FramePreview
          frameId={frameId}
          images={DEMO_PHOTOS}
          borderColor={DEFAULT_FRAME_BACKGROUND_COLOR}
          imageLoading="eager"
          className="max-h-full max-w-full border-0!"
        />
      </div>

      {/* 고른 표시는 카드 오른쪽 위에 둔다 — 저장한 프레임 카드와 같은 자리다(2026-11-09).
          이름 옆에 두면 이름 길이에 따라 자리가 흔들렸다. 폰의 넘기기에서는 가운데 온 카드가 곧 고른 것이라 두지 않는다. */}
      {selected && !carousel ? (
        <span aria-hidden className="absolute right-3 top-3 grid size-6 place-items-center rounded-full bg-(--hc-primary) text-(--hc-primary-contrast)">
          <Check className="h-3.5 w-3.5" />
        </span>
      ) : null}

    </button>
  );
}
