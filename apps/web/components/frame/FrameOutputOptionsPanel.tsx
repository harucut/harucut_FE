"use client";

import { useId } from "react";
import { DISPLAY_NAME_MAX_LENGTH } from "@/lib/fourcutOutput";
import { FOURCUT_FILTERS, type FourcutFilterId } from "@/lib/frameFilters";
import { normalizeHexColor } from "@/lib/themeBackground";
import { ColorSwatches, SWATCH_SELECTED_RING } from "@/components/ui/ColorSwatches";
import { useFilteredPhoto } from "@/hooks/useFilteredPhoto";

type FrameOutputOptionsPanelProps = {
  borderColor: string;
  onBorderColorChange: (color: string) => void;
  outputFilter: FourcutFilterId;
  onOutputFilterChange: (filter: FourcutFilterId) => void;
  /** 꾸민 프레임을 골랐는가. 그 배경은 프레임에 저장돼 있어 테두리 색을 고르지 않는다. */
  hasCustomFrame: boolean;
  /** 보정 견본에 깔 사진 — 고른 첫 장, 아직 안 골랐으면 찍은 첫 장. */
  samplePhoto?: string | null;
  /**
   * 보정을 고를 수 없다 — 비회원(2026-11-15 「비회원이면 보정은 선택 못하도록 해」). 견본은 보이되 잠기고
   * 「회원 전용」이 붙는다. 고른 값은 부른 쪽이 기본으로 되돌린다.
   */
  filtersLocked?: boolean;
  /**
   * 사진 이름(2026-11-15 「사진 이름도 마지막에 바꾸는 게 아니라 꾸미기에서 넣으면 되지 않을까?」). 완성되면 기록에
   * 그 이름으로 남고, 기기에 저장하는 파일 이름도 된다. 비워 두면 날짜·시간으로 붙는다. 나중에 바꾸는 것은 기록에서만 한다.
   * 주지 않으면 이름 칸이 없다.
   */
  photoName?: string;
  onPhotoNameChange?: (name: string) => void;
};

/**
 * 꾸미기 화면(app/create/decorate)의 조작 묶음. 처음(2026-11-14, 시안 B)에는 사진 고르기 화면 미리보기 아래
 * [사진 | 꾸미기] 전환의 꾸미기 쪽이었고, 2026-12-03 부터 따로 화면이다.
 *
 * 예전에는 사진 여덟 장 밑에 「출력 옵션」 상자가 있어 폰에서는 스크롤해야 보였고, 고르는 동안 미리보기가
 * 화면 밖에 있었다. 색은 이름표 단추 다섯 개와 색 코드 입력칸, 보정은 설명 문구가 붙은 상자 넷이었다.
 * 이제 색은 편집기와 같은 동그란 견본이고, 보정은 내 사진에 그 보정을 입힌 견본이다. 고르면 위 미리보기에
 * 바로 보인다.
 *
 * 꾸민 프레임은 테두리 고르기를 아예 두지 않는다. 서버 합성은 프레임에 저장된 배경을 쓰고 보낸 색을
 * 버린다(lib/fourcutCompose.ts 의 usesStoredBackground) — 고르게 두면 고른 색이 저장될 때 조용히 사라진다.
 * 프레임 내용을 못 읽었을 때도 같고, 그때는 꾸미기 화면이 사실과 다시 불러올 길을 말한다(app/create/decorate/page.tsx).
 */
export function FrameOutputOptionsPanel({
  borderColor,
  onBorderColorChange,
  outputFilter,
  onOutputFilterChange,
  hasCustomFrame,
  samplePhoto = null,
  filtersLocked = false,
  photoName,
  onPhotoNameChange,
}: FrameOutputOptionsPanelProps) {
  const nameId = useId();
  return (
    <div className="flex flex-col gap-5">
      {hasCustomFrame ? null : (
        <section className="flex flex-col gap-2.5">
          <h2 className="text-[14px] font-extrabold text-(--hc-text)">테두리</h2>
          {/* 견본은 '#' 없는 값을, 「다른 색」은 '#rrggbb' 를 준다. 세션에는 '#rrggbb' 로 둔다. */}
          <ColorSwatches
            label="테두리 색"
            value={borderColor}
            onChange={(color) => onBorderColorChange(normalizeHexColor(color))}
          />
        </section>
      )}

      <section className="flex flex-col gap-2.5">
        <h2 className="flex items-baseline gap-2 text-[14px] font-extrabold text-(--hc-text)">
          보정
          {filtersLocked ? <span className="text-[12px] font-semibold text-(--hc-muted)">회원 전용</span> : null}
        </h2>
        <div role="group" aria-label="보정" className="flex flex-wrap gap-3">
          {FOURCUT_FILTERS.map((filter) => {
            const selected = outputFilter === filter.id;
            return (
              <button
                key={filter.id}
                type="button"
                aria-pressed={selected}
                disabled={filtersLocked}
                onClick={() => onOutputFilterChange(filter.id)}
                className="flex flex-col items-center gap-1.5 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <span
                  className={`block size-16 overflow-hidden rounded-2xl border border-(--hc-border) bg-(--hc-surface-muted) ${
                    selected ? SWATCH_SELECTED_RING : ""
                  }`}
                >
                  {samplePhoto ? <FilterSample src={samplePhoto} filterId={filter.id} /> : null}
                </span>
                <span
                  className={`text-[12px] ${
                    selected ? "font-extrabold text-(--hc-text)" : "font-semibold text-(--hc-muted)"
                  }`}
                >
                  {filter.label}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {onPhotoNameChange ? (
        <section className="flex flex-col gap-2.5">
          <label htmlFor={nameId} className="text-[14px] font-extrabold text-(--hc-text)">
            사진 이름
          </label>
          <input
            id={nameId}
            value={photoName ?? ""}
            onChange={(event) => onPhotoNameChange(event.target.value)}
            maxLength={DISPLAY_NAME_MAX_LENGTH}
            placeholder="비워 두면 날짜와 시간으로 붙어요"
            enterKeyHint="done"
            className="hc-input w-full rounded-xl border px-3.5 py-3 text-[14px]"
          />
        </section>
      ) : null}
    </div>
  );
}

/** 견본 한 칸(64px). 저장본과 같은 색 표를 입힌 작은 사진이다 — 견본이 고른 결과와 다르게 보이지 않게. */
function FilterSample({ src, filterId }: { src: string; filterId: FourcutFilterId }) {
  const shown = useFilteredPhoto(src, filterId, 240) ?? src;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={shown} alt="" data-filter={filterId} className="size-full object-cover" />;
}
