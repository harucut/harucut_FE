"use client";

import { useEffect, useId, useState } from "react";
import { getApiErrorDetails, getUserFacingApiErrorMessage } from "@/lib/apiError";
import { previewFreeText } from "@/lib/event/eventApi";
import {
  freeTextErrorMessage,
  freeTextLength,
  localFreeTextProblem,
  normalizeFreeText,
  type PublicFreeText,
  type TextPreview,
} from "@/lib/event/freeText";
import type { EventFrameRef } from "@/lib/event/types";
import { outputLogoRect } from "@/lib/event/outputLogo";
import { FrameWithPhotos, frameIsTall, frameRatioStyle } from "@/components/participation/FrameWithPhotos";
import { Sentences } from "@/components/ui/Sentences";
import { useCheckOnLeave } from "@/hooks/useCheckOnLeave";
import { Busy } from "@/components/ui/Busy";

export type FreeTextValue = { text: string; styleId: string };

/** 입력이 멈춘 뒤 미리보기를 부르기까지. 서버는 참가자당 분당 30회까지 받는다. */
export const FREE_TEXT_PREVIEW_DELAY_MS = 400;

/**
 * 참가자 자유 문구(D06). 문구와 글꼴만 고르고, 미리보기는 최종 합성과 같은 서버 렌더 PNG 다 — 화면에서 따로
 * 그리지 않는다(브라우저 글꼴로 그리면 결과와 달라진다). 비워 두면 프레임 그대로 만든다.
 */
export function FreeTextComposer({
  config,
  token,
  eventId,
  captureRunId,
  frame,
  photos,
  value,
  onChange,
  disabled,
  outputLogoUrl,
}: {
  config: PublicFreeText;
  token: string;
  eventId: string;
  /** 지금 회차. 서버는 이 회차에 고정된 행사 설정으로 그린다. 아직 없으면 미리보기를 부르지 않는다. */
  captureRunId: string | null;
  frame: EventFrameRef;
  /** 방금 찍은 사진. 미리보기가 빈 칸이 아니라 내 사진으로 보이게 프레임 아래에 깐다. */
  photos?: readonly (string | null)[];
  value: FreeTextValue;
  onChange: (value: FreeTextValue) => void;
  disabled?: boolean;
  /** 완성 사진에 행사 로고를 얹는 행사면 그 로고 — 미리보기도 결과와 같은 자리에 겹친다. */
  outputLogoUrl?: string | null;
}) {
  const id = useId();
  const { text: rawText, styleId } = value;
  const problem = rawText === "" ? null : localFreeTextProblem(rawText, config);
  // 서버와 같은 규칙으로 정리한 값을 보낸다(앞뒤 공백·빈 줄을 고치는 동안 미리보기를 다시 부르지도 않는다).
  const text = normalizeFreeText(rawText);
  // 결과는 「어느 입력에 대한 것인지」와 함께 둔다. 지금 입력과 다른 결과는 보이지 않는다 — 늦은 응답도 여기서 걸러진다.
  const wanted = text !== "" && !problem && styleId !== "" && captureRunId !== null;
  const key = wanted ? JSON.stringify([captureRunId, frame.frameVersionId, styleId, text]) : null;
  const [result, setResult] = useState<{ key: string; preview?: TextPreview; error?: string } | null>(null);
  const current = result && result.key === key ? result : null;
  const preview = current?.preview ?? null;
  const previewError = current?.error ?? null;
  const loading = key !== null && current === null;

  useEffect(() => {
    if (key === null || captureRunId === null) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      previewFreeText(
        token,
        eventId,
        { captureRunId, frameVersionId: frame.frameVersionId, text, styleId },
        controller.signal,
      )
        .then((rendered) => {
          // 서버가 돌려준 text·styleId 가 이 요청과 다르면 버린다(계약: 늦은 응답이 새 미리보기를 덮지 않게).
          if (rendered.text !== text || rendered.styleId !== styleId) return;
          setResult({ key, preview: rendered });
        })
        .catch((cause) => {
          if (controller.signal.aborted) return;
          setResult({
            key,
            error:
              freeTextErrorMessage(cause) ??
              (getApiErrorDetails(cause).code === "GEN-061"
                ? "미리보기를 너무 자주 불렀어요. 잠시 뒤 다시 보여 드릴게요."
                : getUserFacingApiErrorMessage(cause, "미리보기를 만들지 못했어요. 그래도 사진은 만들 수 있어요.")),
          });
        });
    }, FREE_TEXT_PREVIEW_DELAY_MS);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [key, token, eventId, captureRunId, frame.frameVersionId, text, styleId]);

  const multiline = config.maxLines > 1;
  const inputClass =
    "w-full rounded-xl border border-(--ev-border) bg-(--ev-card) px-3 text-[16px] disabled:opacity-60";
  // 치는 동안에는 덜 쓴 문구다. 칸을 떠난 뒤에 무엇이 안 되는지 말한다.
  const { typing, watch } = useCheckOnLeave();
  const wrong = Boolean(problem) && typing === null;
  const help = typing === null ? (problem ?? previewError) : null;

  return (
    <section aria-labelledby={`${id}-title`} className="ev-readable flex flex-col gap-3" {...watch}>
      <div className="flex items-baseline justify-between gap-2">
        <h2 id={`${id}-title`} className="text-[16px] font-bold">
          사진에 넣을 문구
        </h2>
        <span className="text-[12px] tabular-nums text-(--ev-muted)" aria-live="polite">
          {freeTextLength(rawText)}/{config.maxLength}자
        </span>
      </div>
      <p className="text-[13px] text-(--ev-muted)">비워 두면 프레임에 있는 그대로 만들어요.</p>
      {multiline ? (
        <textarea
          aria-labelledby={`${id}-title`}
          aria-describedby={help ? `${id}-help` : undefined}
          aria-invalid={wrong}
          rows={config.maxLines}
          value={rawText}
          disabled={disabled}
          onChange={(e) => onChange({ text: e.target.value, styleId })}
          className={`${inputClass} py-2`}
        />
      ) : (
        <input
          type="text"
          enterKeyHint="done"
          aria-labelledby={`${id}-title`}
          aria-describedby={help ? `${id}-help` : undefined}
          aria-invalid={wrong}
          value={rawText}
          disabled={disabled}
          onChange={(e) => onChange({ text: e.target.value, styleId })}
          className={`${inputClass} h-12`}
        />
      )}

      {config.styles.length > 1 ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-[13px] font-semibold">글꼴</legend>
          <div className="flex flex-wrap gap-2">
            {config.styles.map((style) => (
              <label
                key={style.id}
                className={`flex min-h-11 items-center gap-2 rounded-full border px-3 text-[14px] ${
                  styleId === style.id ? "border-(--ev-accent)" : "border-(--ev-border)"
                }`}
              >
                <input
                  type="radio"
                  name={`${id}-style`}
                  className="size-4"
                  checked={styleId === style.id}
                  disabled={disabled}
                  onChange={() => onChange({ text: rawText, styleId: style.id })}
                />
                <span
                  aria-hidden
                  className="inline-block size-4 rounded-full border border-(--ev-border)"
                  style={{ background: style.color }}
                />
                <span style={{ fontWeight: style.weight }}>{style.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}

      {help ? (
        <p id={`${id}-help`} role="alert" className="text-[13px] text-(--ev-danger)">
          <Sentences text={help} />
        </p>
      ) : null}

      {preview ? (
        <PreviewCanvas preview={preview} frame={frame} photos={photos} logoUrl={outputLogoUrl ?? undefined} />
      ) : loading ? (
        // 미리보기가 들어올 자리를 먼저 잡는다(PreviewCanvas 와 같은 크기). 글자를 고칠 때마다 아래가 출렁이지 않는다.
        <p
          role="status"
          className={`mx-auto grid place-items-center text-[13px] text-(--ev-muted) ${
            frame.previewUrl ? `rounded-lg border border-(--ev-border) ${frameIsTall(frame.layoutType) ? "h-[min(40svh,24rem)]" : "w-full max-w-72"}` : ""
          }`}
          style={frame.previewUrl ? frameRatioStyle(frame.layoutType) : undefined}
        >
          <Busy>만드는 중</Busy>
        </p>
      ) : null}
    </section>
  );
}

/** 프레임 미리보기 위에 서버가 구운 문구 PNG 를 그 자리(캔버스 px → 비율)에 겹친다. 프레임 그림이 없으면 문구만. */
function PreviewCanvas({
  preview,
  frame,
  photos = [],
  logoUrl,
}: {
  preview: TextPreview;
  frame: EventFrameRef;
  photos?: readonly (string | null)[];
  logoUrl?: string;
}) {
  const pct = (v: number, total: number) => `${(v / total) * 100}%`;
  // 로고 자리는 원본 비율에 달렸다 — 불러온 뒤에 잰다.
  const [logoSize, setLogoSize] = useState<{ url: string; width: number; height: number } | null>(null);
  const logoRect =
    logoUrl && logoSize?.url === logoUrl
      ? outputLogoRect({ width: preview.canvasWidth, height: preview.canvasHeight }, logoSize)
      : null;
  if (!frame.previewUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={preview.image} alt={`미리보기: ${preview.text}`} className="max-h-40 self-center rounded-lg bg-(--ev-card)" />
    );
  }
  // 세로 긴 프레임은 폭으로 맞추면 화면 두 개 높이가 된다. 문구와 미리보기를 한 화면에 보게 높이로 묶는다.
  const tall = preview.canvasHeight > preview.canvasWidth;
  return (
    <div
      className={`relative mx-auto overflow-hidden rounded-lg border border-(--ev-border) ${tall ? "h-[min(40svh,24rem)]" : "w-full max-w-72"}`}
      style={{ aspectRatio: `${preview.canvasWidth} / ${preview.canvasHeight}` }}
    >
      <div className="absolute inset-0">
        <FrameWithPhotos frame={frame} photos={photos} className="size-full" />
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={preview.image}
        alt={`미리보기: ${preview.text}`}
        className="absolute"
        style={{
          left: pct(preview.x, preview.canvasWidth),
          top: pct(preview.y, preview.canvasHeight),
          width: pct(preview.width, preview.canvasWidth),
          height: pct(preview.height, preview.canvasHeight),
        }}
      />
      {logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={logoUrl}
          alt=""
          className={logoRect ? "absolute" : "absolute opacity-0"}
          onLoad={(e) => {
            const { naturalWidth, naturalHeight } = e.currentTarget;
            if (naturalWidth > 0 && naturalHeight > 0) setLogoSize({ url: logoUrl, width: naturalWidth, height: naturalHeight });
          }}
          style={
            logoRect
              ? {
                  left: pct(logoRect.x, preview.canvasWidth),
                  top: pct(logoRect.y, preview.canvasHeight),
                  width: pct(logoRect.width, preview.canvasWidth),
                  height: pct(logoRect.height, preview.canvasHeight),
                }
              : undefined
          }
        />
      ) : null}
    </div>
  );
}
