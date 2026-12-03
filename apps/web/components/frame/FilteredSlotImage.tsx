"use client";

import type { ComponentProps } from "react";
import { useFilteredPhoto } from "@/hooks/useFilteredPhoto";
import type { FourcutFilterId } from "@/lib/frameFilters";

/** 미리보기 칸 사진의 긴 변. 큰 꾸미기 미리보기(폰 높이 44dvh·PC 640px)를 고해상도 화면에서도 덮는다. */
const SLOT_PREVIEW_MAX_SIDE = 1200;

/**
 * 칸 사진. 보정은 CSS filter 가 아니라 저장본과 같은 색 표를 입힌 사진으로 보여 준다(hooks/useFilteredPhoto.ts).
 */
export function FilteredSlotImage({
  src,
  filterId,
  ...rest
}: Omit<ComponentProps<"img">, "src"> & { src: string; filterId: FourcutFilterId }) {
  const shown = useFilteredPhoto(src, filterId, SLOT_PREVIEW_MAX_SIDE) ?? src;
  // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
  return <img {...rest} src={shown} data-filter={filterId} />;
}
