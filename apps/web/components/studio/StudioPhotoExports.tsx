"use client";

import { useCallback, useEffect, useState } from "react";
import { ExportList, ExportLoadError, openWithoutReferrer, useExportList } from "@/components/studio/exportShared";
import { KindNotice, type KindNoticeValue } from "@/components/studio/studioShared";
import { getApiErrorDetails, getUserFacingApiErrorMessage } from "@/lib/apiError";
import {
  MAX_EXPORT_PHOTOS,
  createPhotoExport,
  getPhotoExportDownload,
  listPhotoExports,
  type PhotoFilter,
  type PhotoExport,
} from "@/lib/studio/photosApi";
import { Sentences } from "@/components/ui/Sentences";
import { Busy } from "@/components/ui/Busy";

/** 묶기를 시작했다는 답이 화면 아래 띠에 머무는 시간. */
const BAR_NOTICE_MS = 6_000;

/**
 * 사진 묶음 다운로드(R5 8절, ADR-0008 §4). 요청 하나가 긴 압축을 맡지 않는다 — 만들기를 누르면 서버가 접수하고,
 * 이 화면은 상태를 다시 물어 다 되면 받는다. 받을 때마다 서버가 권한과 담긴 사진을 다시 본다.
 */
export function StudioPhotoExports({
  eventId,
  selectedIds,
  filter,
  onCreated,
  onClearSelection,
}: {
  eventId: string;
  /** 고른 사진. 비어 있으면 「전체」만 할 수 있다. */
  selectedIds: number[];
  /** 지금 사진함 필터 — 「전체 묶어 받기」에 그대로 쓴다(서버 ExportFilter 가 같은 조건을 받는다). */
  filter?: Pick<PhotoFilter, "channel" | "from" | "to" | "frameVersionId">;
  onCreated: () => void;
  /** 고른 사진 비우기. 고른 동안 화면 아래 바에 둔다. */
  onClearSelection?: () => void;
}) {
  const narrowed = Object.fromEntries(Object.entries(filter ?? {}).filter(([, value]) => value !== undefined)) as NonNullable<typeof filter>;
  const [busy, setBusy] = useState<string | null>(null);
  // inBar: 화면 아래 띠에서 눌렀다. 그 띠에 답한다 — 이 구역은 사진을 고르는 동안 화면 밖에 있다.
  const [notice, setNotice] = useState<(KindNoticeValue & { inBar: boolean }) | null>(null);
  const { exports, loadError, load, prepend } = useExportList(useCallback(() => listPhotoExports(eventId), [eventId]));

  // 묶기를 시작했다는 답은 잠시 띠에 남겼다가 이 구역으로 옮긴다. 실패는 고른 사진이 남아 있는 동안 띠에 둔다.
  useEffect(() => {
    if (!notice?.inBar || notice.kind !== "ok") return;
    const timer = window.setTimeout(() => setNotice({ ...notice, inBar: false }), BAR_NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const create = async (target: Parameters<typeof createPhotoExport>[1], key: string) => {
    setBusy(key);
    setNotice(null);
    try {
      const created = await createPhotoExport(eventId, target);
      prepend(created);
      setNotice({
        kind: "ok",
        text: `${created.photoCount}장을 묶고 있어요. 다 되면 「한꺼번에 받기」에서 받을 수 있어요.`,
        inBar: key === "selected",
      });
      onCreated();
    } catch (cause) {
      setNotice({ kind: "error", text: getUserFacingApiErrorMessage(cause, "묶음을 만들지 못했어요."), inBar: key === "selected" });
    } finally {
      setBusy(null);
    }
  };

  const download = async (item: PhotoExport) => {
    setBusy(item.exportId);
    setNotice(null);
    try {
      const { url } = await getPhotoExportDownload(eventId, item.exportId);
      openWithoutReferrer(url);
    } catch (cause) {
      setNotice({ kind: "error", text: getUserFacingApiErrorMessage(cause, "묶음을 받지 못했어요."), inBar: false });
      // 만료 · 무효(담긴 사진이 지워짐 등)는 서버가 그 자리에서 상태를 바꾼다 — 목록을 맞춘다.
      if (getApiErrorDetails(cause).code === "EXPORT-002") void load();
    } finally {
      setBusy(null);
    }
  };

  const tooMany = selectedIds.length > MAX_EXPORT_PHOTOS;
  const selecting = selectedIds.length > 0;
  const barNotice = notice?.inBar && (selecting || notice.kind === "ok") ? notice : null;

  return (
    <section aria-labelledby="studio-exports-title" className="flex flex-col gap-3">
      <h2 id="studio-exports-title" className="text-[18px] font-bold">
        한꺼번에 받기
      </h2>
      {/*
        사진을 고르는 동안 받기 버튼을 찾으러 내려가지 않게, 고른 사진이 생기면 이 줄이 화면 아래로 붙는다.
        같은 요소가 자리만 바꾼다 — 고른 것을 묶는 버튼은 하나뿐이다.
      */}
      <div
        className={
          selecting
            ? "fixed inset-x-0 bottom-0 z-30 flex flex-wrap items-center justify-center gap-2 border-t border-(--hc-border) bg-(--hc-surface-soft) px-4 pb-[max(0.625rem,env(safe-area-inset-bottom))] pt-2.5 backdrop-blur-xl"
            : "flex flex-wrap gap-2"
        }
      >
        {selecting && tooMany ? (
          <p role="alert" className="w-full text-[13px] text-(--hc-danger)">
            {MAX_EXPORT_PHOTOS.toLocaleString("ko-KR")}장까지만 고를 수 있어요.
          </p>
        ) : null}
        {selecting && barNotice ? (
          <div className="w-full">
            <KindNotice notice={barNotice} />
          </div>
        ) : null}
        {selecting ? (
          <span className="mr-auto text-[13px] font-semibold">
            <span className="font-mono tabular-nums">{selectedIds.length}</span>장 골랐어요
          </span>
        ) : null}
        {selecting && onClearSelection ? (
          <button
            type="button"
            onClick={onClearSelection}
            className="h-11 rounded-full px-3 text-[13px] font-semibold text-(--hc-muted) transition hover:text-(--hc-text)"
          >
            고르기 취소
          </button>
        ) : null}
        <button
          type="button"
          disabled={busy !== null || selectedIds.length === 0 || tooMany}
          onClick={() => void create({ photoIds: selectedIds }, "selected")}
          className={`h-11 rounded-full px-4 text-[13px] font-semibold disabled:opacity-50 ${selecting ? "hc-button-primary" : "hc-button-secondary"}`}
        >
          {busy === "selected" ? <Busy>묶는 중</Busy> : `고른 사진 묶어 받기 (${selectedIds.length})`}
        </button>
        {selecting ? null : (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void create({ filter: narrowed }, "all")}
            className="h-11 rounded-full border border-(--hc-border) px-4 text-[13px] font-semibold transition enabled:hover:border-(--hc-border-strong) disabled:opacity-50"
          >
            {busy === "all" ? <Busy>묶는 중</Busy> : Object.keys(narrowed).length > 0 ? "이 조건의 사진 전체 묶어 받기" : "완성된 사진 전체 묶어 받기"}
          </button>
        )}
      </div>
      {barNotice && !selecting ? (
        <div className="fixed inset-x-0 bottom-0 z-30 flex justify-center border-t border-(--hc-border) bg-(--hc-surface-soft) px-4 pb-[max(0.875rem,env(safe-area-inset-bottom))] pt-3.5 backdrop-blur-xl">
          <KindNotice notice={barNotice} />
        </div>
      ) : null}
      <p className="text-[12px] text-(--hc-muted)">
        <Sentences text={`한 번에 ${MAX_EXPORT_PHOTOS.toLocaleString("ko-KR")}장까지 묶어요. 다 된 묶음은 24시간 동안 받을 수 있어요.`} />
      </p>
      {notice && !barNotice ? <KindNotice notice={notice} /> : null}
      {loadError ? <ExportLoadError message={loadError} label="목록 다시 불러오기" onRetry={() => void load()} /> : null}

      <ExportList exports={exports} busy={busy} onDownload={(item) => void download(item)} />
    </section>
  );
}
