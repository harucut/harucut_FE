"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { getUserFacingApiErrorMessage } from "@/lib/apiError";
import type { ExportStatus } from "@/lib/studio/photosApi";
import { Busy } from "@/components/ui/Busy";

/** 사진 묶음(행사 하나 · 여러 행사)이 같이 쓰는 것 — 상태 이름, 다시 묻는 간격, 목록 받기와 목록 그리기. */

const STATUS_LABEL: Record<ExportStatus, string> = {
  PENDING: "기다리는 중",
  RUNNING: "묶는 중",
  DONE: "받을 수 있어요",
  FAILED: "만들지 못했어요",
  EXPIRED: "기간이 지났어요",
};

/** 만드는 중인 묶음이 있을 때 다시 묻는 간격. 압축은 서버 작업이 맡고 이 화면은 상태만 본다. */
export const EXPORT_POLL_MS = 5_000;

function formatSize(bytes?: number | null) {
  if (!bytes) return "";
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(bytes / 1024))}KB`;
}

/** 짧은 서명 URL 로 이동한다. 이 화면 주소가 Referer 로 저장소에 넘어가지 않게 noreferrer 링크를 쓴다. */
export function openWithoutReferrer(url: string) {
  const link = document.createElement("a");
  link.href = url;
  link.rel = "noreferrer";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

type ExportItem = { exportId: string; status: ExportStatus; photoCount: number; sizeBytes?: number | null };

/**
 * 묶음 목록 받기 + 만드는 중인 묶음이 있는 동안 다시 묻기. `list` 는 `useCallback` 으로 고정해 넘기고,
 * 아직 받을 범위가 없으면 null 을 넘긴다(그동안은 아무것도 묻지 않는다).
 */
export function useExportList<E extends ExportItem>(list: (() => Promise<E[]>) | null) {
  const [exports, setExports] = useState<E[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // 목록 요청의 세대. 새 요청·묶음 만들기·범위 바꾸기가 올린다 — 그 전에 시작한 목록 응답이 방금 만든 묶음을
  // 지우거나 새 범위의 목록을 덮지 않게(Codex #543).
  const listGenerationRef = useRef(0);

  const load = useCallback(async () => {
    if (!list) return;
    const generation = ++listGenerationRef.current;
    try {
      const next = await list();
      if (generation !== listGenerationRef.current) return;
      setExports(next);
      setLoadError(null);
    } catch (cause) {
      if (generation !== listGenerationRef.current) return;
      // 실패를 빈 목록으로 바꾸면 있던 묶음이 없는 것처럼 보인다. 있던 목록은 두고 실패를 알린다.
      setLoadError(getUserFacingApiErrorMessage(cause, "묶음 목록을 불러오지 못했어요."));
    }
  }, [list]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 마운트 시(범위가 정해지면) 원격 조회
    void load();
  }, [load]);

  const working = (exports ?? []).some((e) => e.status === "PENDING" || e.status === "RUNNING");
  // 앞 조회가 끝난 뒤에 다음 조회를 예약한다. 고정 간격으로 쏘면 조회가 간격보다 오래 걸릴 때 매번 새 요청이
  // 앞 응답을 세대 검사로 버리게 해 다 된 묶음이 영영 안 보인다(Codex #543).
  useEffect(() => {
    if (!working) return;
    let cancelled = false;
    let timer: number | undefined;
    const tick = async () => {
      await load();
      if (!cancelled) timer = window.setTimeout(() => void tick(), EXPORT_POLL_MS);
    };
    timer = window.setTimeout(() => void tick(), EXPORT_POLL_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [working, load]);

  /** 방금 만든 묶음을 목록 맨 앞에 둔다. 그 전에 시작한 목록 응답은 버린다. */
  const prepend = (created: E) => {
    listGenerationRef.current += 1;
    setExports((prev) => [created, ...(prev ?? []).filter((e) => e.exportId !== created.exportId)]);
  };

  /** 범위를 바꿀 때 — 앞 범위의 목록을 비우고, 그 전에 시작한 목록 응답은 버린다. */
  const reset = () => {
    listGenerationRef.current += 1;
    setExports(null);
  };

  return { exports, loadError, load, prepend, reset };
}

/** 목록을 못 받았을 때 — 문장과 다시 받는 버튼 한 줄. */
export function ExportLoadError({ message, label, onRetry }: { message: string; label: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 text-[13px] text-(--hc-danger)">
      {message}
      <button
        type="button"
        onClick={onRetry}
        className="h-11 rounded-full border border-(--hc-border) px-4 font-semibold text-(--hc-text)"
      >
        {label}
      </button>
    </div>
  );
}

/** 만든 묶음 목록. 다 된 것만 「받기」가 붙는다. `detail` 은 장수·상태 뒤에 덧붙이는 줄(여러 행사 묶음의 행사별 장수). */
export function ExportList<E extends ExportItem>({
  exports,
  busy,
  onDownload,
  summaryClassName,
  detail,
}: {
  exports: E[] | null;
  /** 지금 하는 일. 받고 있는 묶음이면 그 exportId. */
  busy: string | null;
  onDownload: (item: E) => void;
  summaryClassName?: string;
  detail?: (item: E) => ReactNode;
}) {
  if (!exports || exports.length === 0) return null;
  return (
    <ul className="flex flex-col gap-2">
      {exports.map((item) => (
        <li
          key={item.exportId}
          className="hc-surface-well flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3 py-2 text-[13px]"
        >
          <span className={summaryClassName}>
            {item.photoCount}장 · {STATUS_LABEL[item.status]}
            {item.status === "DONE" && item.sizeBytes ? ` · ${formatSize(item.sizeBytes)}` : ""}
            {detail?.(item)}
          </span>
          {item.status === "DONE" ? (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => onDownload(item)}
              className="hc-button-primary h-11 rounded-full px-4 text-[13px] font-semibold disabled:opacity-50"
            >
              {busy === item.exportId ? <Busy>준비 중</Busy> : "받기"}
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
