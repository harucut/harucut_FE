"use client";

import { useState } from "react";
import { adminErrorMessage, formatDateTime } from "@/components/admin/adminShared";
import { FrameVersionManager } from "@/components/studio/FrameVersionManager";
import { KindNotice, LoadErrorRetry, useLoad, type KindNoticeValue } from "@/components/studio/studioShared";
import { getFrameConfig } from "@/constants/frames";
import { frameIdFromFrameType } from "@/lib/frameApi";
import {
  listSystemFrames,
  listSystemFrameVersions,
  publishSystemFrame,
  restoreSystemFrameVersion,
  revokeSystemFrameVersion,
  type SystemFrame,
} from "@/lib/admin/cmsApi";
import { parseAssetTitle } from "@/lib/serverAssets";
import { Sentences } from "@/components/ui/Sentences";
import { Busy } from "@/components/ui/Busy";

/**
 * 시스템 프레임 발행. 시스템 기본 프레임은 프레임마다 한 번 발행해야 행사에서 고를 수 있다.
 * 만들고 고치는 일은 여기서 하지 않는다. `[배경]`·`[스티커]` 항목은 편집기 소재라 발행 대상이 아니다(docs/frame-assets.md).
 */
export function AdminFrames() {
  const { data: frames, error, load } = useLoad(listSystemFrames, "시스템 프레임을 불러오지 못했어요.", adminErrorMessage);
  const [busy, setBusy] = useState<number | null>(null);
  const [notices, setNotices] = useState<Record<number, KindNoticeValue>>({});
  // 방금 발행한 판. 펴 둔 회수 목록이 이걸 보고 다시 받는다.
  const [published, setPublished] = useState<Record<number, number>>({});

  const publish = async (frame: SystemFrame) => {
    setBusy(frame.frameId);
    setNotices((prev) => {
      const next = { ...prev };
      delete next[frame.frameId];
      return next;
    });
    try {
      const { versionNo } = await publishSystemFrame(frame.frameId);
      setPublished((prev) => ({ ...prev, [frame.frameId]: versionNo }));
      setNotices((prev) => ({ ...prev, [frame.frameId]: { kind: "ok", text: `${versionNo}번째 발행본을 만들었어요.` } }));
    } catch (cause) {
      setNotices((prev) => ({
        ...prev,
        [frame.frameId]: { kind: "error", text: adminErrorMessage(cause, "발행하지 못했어요. 프레임을 확인해 주세요.") },
      }));
    } finally {
      setBusy(null);
    }
  };

  if (error) return <LoadErrorRetry message={error} onRetry={() => void load()} />;
  if (!frames) {
    return (
      <p role="status" className="text-[14px] text-(--hc-muted)">
        시스템 프레임을 불러오는 중…
      </p>
    );
  }

  const publishable = frames.filter((frame) => parseAssetTitle(frame.title) === null);
  const assetCount = frames.length - publishable.length;

  return (
    <div className="flex flex-col gap-3">
      <p className="max-w-[65ch] text-[13px] leading-relaxed text-(--hc-muted)">
        <Sentences text="발행해야 행사 설정의 프레임 목록에 나타나요. 고친 뒤에는 새로 발행해 주세요. 이미 게시한 행사는 고른 발행본을 그대로 써요." />
      </p>
      {publishable.length === 0 ? <p className="text-[14px] text-(--hc-muted)">발행할 시스템 프레임이 없어요.</p> : null}
      <ul className="flex flex-col divide-y divide-(--hc-border)">
        {publishable.map((frame) => {
          const notice = notices[frame.frameId];
          return (
            <li key={frame.frameId} className="flex flex-col gap-2 py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="break-words text-[14px] font-semibold">{frame.title?.trim() || "이름 없는 프레임"}</p>
                  <p className="text-[12px] text-(--hc-muted)">
                    {getFrameConfig(frameIdFromFrameType(frame.frameType)).name}
                    {frame.updatedAt ? ` · ${formatDateTime(frame.updatedAt)} 수정` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void publish(frame)}
                  className="h-11 shrink-0 rounded-full border border-(--hc-border) px-4 text-[13px] font-semibold transition hover:border-(--hc-border-strong) disabled:opacity-50"
                >
                  {busy === frame.frameId ? <Busy>발행 중</Busy> : "발행"}
                </button>
              </div>
              <FrameVersionManager
                load={() => listSystemFrameVersions(frame.frameId)}
                revoke={(version, reason) => revokeSystemFrameVersion(version.frameVersionId, reason)}
                restore={(version) => restoreSystemFrameVersion(version.frameVersionId)}
                revision={published[frame.frameId]}
              />
              {notice ? <KindNotice notice={notice} /> : null}
            </li>
          );
        })}
      </ul>
      {assetCount > 0 ? (
        <p className="text-[12px] text-(--hc-muted)">배경·스티커 소재 {assetCount}개는 발행 대상이 아니라 빼고 보여 줘요.</p>
      ) : null}
    </div>
  );
}
