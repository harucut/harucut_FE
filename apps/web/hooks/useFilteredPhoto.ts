"use client";

import { useEffect, useState } from "react";
import { loadImage } from "@/lib/canvas/loaders";
import { applyFilterToImageData, type FourcutFilterId } from "@/lib/frameFilters";

/*
  미리보기에 보정을 입힌 사진 주소(2026-12-03). 저장본과 **같은 색 표**를 같은 함수(applyFilterToImageData)로 입힌다 —
  예전처럼 CSS filter 로 비슷하게 흉내 내지 않는다. 화면 크기에 맞춰 줄인 사진에 입히므로 색은 같고 해상도만 다르다.

  같은 사진·보정·크기는 한 번만 만든다. 많이 쌓이면 오래된 것부터 지운다(주소 해제).
*/

const MAX_CACHED = 64;
const results = new Map<string, Promise<string>>();
const decoded = new Map<string, Promise<HTMLImageElement>>();

function decode(src: string) {
  let pending = decoded.get(src);
  if (!pending) {
    pending = loadImage(src);
    decoded.set(src, pending);
    pending.catch(() => decoded.delete(src));
    if (decoded.size > 12) decoded.delete(decoded.keys().next().value as string);
  }
  return pending;
}

/** 다음 작업(task)까지 미룬다. */
const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

async function render(src: string, filterId: FourcutFilterId, maxSide: number) {
  const image = await decode(src);
  // 같은 사진의 보정 견본 여러 장이 한 디코딩을 기다렸다가 한꺼번에 깨어나면, 그 계산이 한 덩어리로 돌아 화면이 멎는다
  // (갤럭시 A32 실측 2026-12-03: 꾸미기에 들어가며 견본 8장이 한 작업으로 0.6초). 한 장씩 다음 작업으로 넘겨
  // 사이사이 화면을 그리고 터치를 받게 한다.
  await nextTask();
  const naturalWidth = image.naturalWidth || image.width || 1;
  const naturalHeight = image.naturalHeight || image.height || 1;
  const scale = Math.min(1, maxSide / Math.max(naturalWidth, naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(naturalHeight * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2d context not available");
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  applyFilterToImageData(pixels, filterId);
  ctx.putImageData(pixels, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
  if (!blob) throw new Error("toBlob failed");
  return URL.createObjectURL(blob);
}

function filtered(src: string, filterId: FourcutFilterId, maxSide: number) {
  const key = `${filterId}|${maxSide}|${src}`;
  let pending = results.get(key);
  if (pending) {
    // 최근에 쓴 것을 뒤로 — 지울 때 앞에서부터 지운다.
    results.delete(key);
    results.set(key, pending);
    return pending;
  }
  pending = render(src, filterId, maxSide);
  results.set(key, pending);
  pending.catch(() => results.delete(key));
  while (results.size > MAX_CACHED) {
    const [oldKey, oldUrl] = results.entries().next().value as [string, Promise<string>];
    results.delete(oldKey);
    void oldUrl.then((url) => URL.revokeObjectURL(url), () => undefined);
  }
  return pending;
}

/**
 * `src` 에 보정을 입힌 주소. 만드는 동안은 같은 사진의 직전 결과(없으면 원본)를 보여 준다 — 보정을 바꿀 때 원본이
 * 번쩍이지 않게. 만들지 못하면(디코딩·캔버스 실패) 원본을 그대로 둔다.
 */
export function useFilteredPhoto(src: string | null, filterId: FourcutFilterId, maxSide: number): string | null {
  const [shown, setShown] = useState<{ src: string; url: string } | null>(null);

  useEffect(() => {
    if (!src || filterId === "NONE") return;
    let alive = true;
    filtered(src, filterId, maxSide).then(
      (url) => {
        if (alive) setShown({ src, url });
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [src, filterId, maxSide]);

  if (!src) return null;
  if (filterId === "NONE") return src;
  return shown?.src === src ? shown.url : src;
}
