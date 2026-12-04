"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { FrameOutputOptionsPanel } from "@/components/frame/FrameOutputOptionsPanel";
import { FramePreview } from "@/components/frame/FramePreview";
import { PageHeader } from "@/components/layout/PageHeader";
import { FRAME_LAYOUTS } from "@/constants/frameLayouts";
import { RetryButton } from "@/components/ui/LoadFailed";
import { useRemoteFrameThemeState } from "@/hooks/useRemoteFrameTheme";
import { useUnsavedWorkGuard } from "@/hooks/useUnsavedWorkGuard";
import { DEFAULT_FOURCUT_FILTER } from "@/lib/frameFilters";
import { useGuestTrialStore } from "@/lib/guestTrialStore";
import { useShootSession } from "@/lib/shootSessionStore";
import { resolveFrameBackgroundColor } from "@/lib/themeBackground";
import { backToSelect, markDecorateEntry, openResultFromDecorate } from "@/lib/decorateHistory";

/**
 * 꾸미기 — 사진을 다 고른 뒤 한 단계(2026-12-03 「꾸미기 페이지도 아예 하나 더 추가해서 넣어줘 지금처럼 고르게 하는 게 아니라」).
 *
 * 예전에는 사진 고르기 화면 미리보기 아래 [사진 | 꾸미기] 전환의 한쪽이었다. 이제 고르기는 고르기만 하고, 다 고르면 이
 * 화면으로 온다. 완성될 모습(번호 없는 미리보기)을 크게 보며 테두리·보정·이름을 고르고, 「하루컷 생성하기」로 합성한다
 * (2026-12-03 「사진 생성 단계로 넘어갈 때는 다음 단계로 말고 하루컷 생성하기로」).
 *
 * 테두리·보정 잠금 규칙은 고르기 화면에 있던 그대로다(아래 주석). 뒤로가기는 고르기로 — 고른 사진은 그대로다.
 */
export default function ShootDecoratePage() {
  const router = useRouter();
  const {
    frameId,
    remoteFrameId,
    shots,
    selectedIndexes,
    borderColor,
    outputFilter,
    photoName,
    setBorderColor,
    setOutputFilter,
    setPhotoName,
  } = useShootSession();

  /*
    비회원은 보정을 고르지 못한다(2026-11-15 「비회원이면 보정은 선택 못하도록 해」). 견본은 잠근 채 보여 준다.
    쿠키를 읽기 전(첫 렌더)에는 누구인지 몰라 잠가 둔다. 비회원으로 확정되면 고른 보정도 기본으로 되돌린다(예전 세션에 남은 값).
  */
  const accessMode = useGuestTrialStore((state) => state.accessMode);
  const guestHydrated = useGuestTrialStore((state) => state.hydrated);
  const isGuest = guestHydrated && accessMode === "guest";
  const filtersLocked = !guestHydrated || isGuest;
  useEffect(() => {
    if (isGuest && outputFilter !== DEFAULT_FOURCUT_FILTER) setOutputFilter(DEFAULT_FOURCUT_FILTER);
  }, [isGuest, outputFilter, setOutputFilter]);

  // 성공과 실패를 따로 받는다. 못 읽은 것을 "꾸민 프레임이 아니다"로 뭉개면 잠겨야 할 테두리 색 고르기가 열린다.
  const { data: themeData, error: themeError, reload: reloadTheme } = useRemoteFrameThemeState(remoteFrameId, frameId);
  useUnsavedWorkGuard(shots.length > 0);

  const slotMedia = selectedIndexes.map((index) => (index == null ? null : shots[index] ? { src: shots[index] } : null));
  const complete = slotMedia.every((item) => item != null);

  // 들어오기 전에 막을 일은 고르기 화면이 막는다. 주소로 바로 왔거나 사진이 비었으면 앞 단계로 돌려보낸다.
  useEffect(() => {
    if (!frameId) router.replace("/create");
    else if (!complete) router.replace("/create/select");
  }, [complete, frameId, router]);

  useEffect(() => { router.prefetch("/create/result"); }, [router]);
  // 고르기에서 막 왔으면 이 방문 기록에 표식을 단다 — 「사진 다시 고르기」·완성이 기록을 어떻게 다룰지 정한다.
  useEffect(() => { markDecorateEntry(); }, []);

  /*
    테두리 색은 기본 프레임에서만 고른다 — 저장한(꾸민) 프레임이면 색 고르기가 없다(2026-11-15). 잠금은 내용이 아니라
    "꾸민 프레임인가"로 가른다 — 서버 합성은 remoteFrameId 만 보고 프레임에 저장된 배경을 쓰며 보낸 색은 버린다
    (lib/fourcutCompose.ts 의 usesStoredBackground). 못 읽었으면 그 사실은 아래 배너가 말한다.
  */
  const hasCustomFrame = remoteFrameId != null;
  const samplePhoto = slotMedia[0]?.src ?? null;
  const effectiveBorderColor = resolveFrameBackgroundColor(themeData, borderColor);

  // 완성 화면으로 — 고르기·꾸미기를 기록에 남기지 않는다. 완성된 뒤에는 다시 고르거나 꾸미지 않는다(lib/decorateHistory.ts).
  const handleCreate = () => {
    openResultFromDecorate(router);
  };

  if (!frameId || !complete) return null;
  const layout = FRAME_LAYOUTS[frameId];

  return (
    <main className="hc-page-app min-h-dvh px-4 py-6 text-(--hc-text)">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
        <PageHeader
          title="꾸미기"
          backHref="/create/select"
          backLabel="사진 다시 고르기"
          // 고르기에서 왔으면 기록을 쌓지 않고 되돌아간다 — 쌓이면 완성 뒤 뒤로가기가 꾸미기·고르기를 다시 지난다.
          onBackClick={(event) => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            if (backToSelect(router)) event.preventDefault();
          }}
        />

        {themeError ? (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-(--hc-border) bg-(--hc-surface) px-4 py-3"
          >
            <p className="text-[12px] leading-[1.6] text-(--hc-muted)">프레임을 불러오지 못해 배경색을 바꿀 수 없어요.</p>
            <RetryButton onClick={reloadTheme} />
          </div>
        ) : null}

        <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-8">
          {/*
            완성될 모습. 폰에서는 첫 화면의 위 절반을 넘지 않게 높이로 묶고, 그 상자 안에 잘리지 않게 맞춘다(object-contain).
            높이만 묶고 폭을 비율에 맡기면 가로로 넓은 프레임이 칸 밖으로 넘쳐 옆 패널을 덮었다(2026-12-04 가로 화면).
            상자 높이도 칸 폭으로 그릴 수 있는 만큼까지만 — 가로 프레임 위아래에 빈 칸이 크게 남지 않게.
          */}
          <section className="flex justify-center rounded-2xl border border-(--hc-border) bg-(--hc-surface) p-3 [container-type:inline-size] lg:sticky lg:top-6">
            <div
              className="flex h-[min(44dvh,420px,calc(100cqw/var(--frame-ratio)))] w-full items-center justify-center [container-type:size] lg:h-[min(70dvh,640px,calc(100cqw/var(--frame-ratio)))]"
              style={{ "--frame-ratio": layout ? layout.totalWidth / layout.totalHeight : 1 } as React.CSSProperties}
            >
              <div className="w-[min(100cqw,calc(100cqh*var(--frame-ratio)))]">
                <FramePreview
                  frameId={frameId}
                  media={slotMedia}
                  theme={themeData}
                  borderColor={effectiveBorderColor}
                  outputFilter={outputFilter}
                  imageLoading="eager"
                  // 미리보기 부품의 1px 테두리는 완성본에 없다 — 꾸미기에서 보이면 저장될 선으로 착각한다(2026-12-04).
                  className="w-full border-0!"
                />
              </div>
            </div>
          </section>

          <div className="flex flex-col gap-4">
            <FrameOutputOptionsPanel
              borderColor={borderColor}
              onBorderColorChange={setBorderColor}
              outputFilter={outputFilter}
              onOutputFilterChange={setOutputFilter}
              hasCustomFrame={hasCustomFrame}
              samplePhoto={samplePhoto}
              filtersLocked={filtersLocked}
              photoName={photoName}
              onPhotoNameChange={setPhotoName}
            />

            <section className="sticky bottom-0 z-10 bg-(--hc-page-gradient-app) py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:relative">
              <button
                type="button"
                onClick={handleCreate}
                className="hc-button-primary inline-flex h-12 w-full items-center justify-center rounded-full px-5 text-[15px] font-extrabold"
              >
                하루컷 생성하기
              </button>
            </section>
          </div>
        </div>
      </div>
    </main>
  );
}
