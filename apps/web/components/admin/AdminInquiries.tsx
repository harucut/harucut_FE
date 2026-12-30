"use client";

import { useState } from "react";
import { AdminListBody, adminErrorMessage, formatDateTime } from "@/components/admin/adminShared";
import { KindNotice, useLoad, type KindNoticeValue } from "@/components/studio/studioShared";
import { listInquiries, updateInquiry, type Inquiry, type InquiryStatus } from "@/lib/admin/cmsApi";
import { Busy } from "@/components/ui/Busy";

const STATUS_LABEL: Record<InquiryStatus, string> = {
  NEW: "새 문의",
  CONTACTED: "연락함",
  QUOTED: "견적 보냄",
  WON: "계약됨",
  LOST: "종료",
};

const CHANNEL_LABEL: Record<string, string> = { BYOD: "참가자 휴대폰", BOOTH: "현장 부스" };

/** 문의 목록 — 상담 상태와 담당 메모를 남기고, 계약으로 넘긴다(R5 10절 「문의에서 서비스 오픈까지」). */
export function AdminInquiries({ onStartContract }: { onStartContract: (inquiry: Inquiry) => void }) {
  const { data: items, setData: setItems, error, load } = useLoad(listInquiries, "문의를 불러오지 못했어요.", adminErrorMessage);
  const [notes, setNotes] = useState<Record<string, string>>({});
  // 저장 중인 문의. status 는 고른 상태로, 응답이 올 때까지 그 값을 보인다.
  const [busy, setBusy] = useState<{ id: string; status?: InquiryStatus } | null>(null);
  const [notice, setNotice] = useState<(KindNoticeValue & { at: string }) | null>(null);

  const save = async (inquiry: Inquiry, patch: { status?: InquiryStatus; assigneeNote?: string }) => {
    if (busy) return;
    setBusy({ id: inquiry.inquiryId, status: patch.status });
    setNotice(null);
    try {
      const updated = await updateInquiry(inquiry.inquiryId, patch);
      setItems((prev) => (prev ?? []).map((i) => (i.inquiryId === updated.inquiryId ? updated : i)));
      // 메모 초안은 「그 메모를 보냈고, 지금 초안이 보낸 값 그대로」일 때만 지운다. 상태만 바꿨거나 저장을 기다리는
      // 사이 더 적었으면 초안을 그대로 둔다(Codex #546).
      if (patch.assigneeNote !== undefined) {
        const sent = patch.assigneeNote;
        // 「메모 저장」은 저장하면 사라진다. 그 자리에 있던 포커스를 메모 칸으로 돌려준다.
        if (document.activeElement?.id === `inquiry-save-${inquiry.inquiryId}`) {
          document.getElementById(`inquiry-note-${inquiry.inquiryId}`)?.focus();
        }
        setNotes((prev) => {
          if (prev[inquiry.inquiryId] !== sent) return prev;
          const next = { ...prev };
          delete next[inquiry.inquiryId];
          return next;
        });
      }
      setNotice({
        at: inquiry.inquiryId,
        kind: "ok",
        text: patch.status ? "상태를 저장했어요." : "메모를 저장했어요.",
      });
    } catch (cause) {
      setNotice({ at: inquiry.inquiryId, kind: "error", text: adminErrorMessage(cause, "문의를 바꾸지 못했어요.") });
    } finally {
      setBusy(null);
    }
  };

  return (
    <AdminListBody
      error={error}
      onRetry={() => void load()}
      items={items}
      emptyText="아직 문의가 없어요."
      statusLabels={STATUS_LABEL}
      keep={(inquiry) => inquiry.inquiryId === busy?.id || inquiry.inquiryId === notice?.at}
    >
      {(items) => (
        <ul className="flex flex-col gap-3">
          {items.map((inquiry) => {
            const note = notes[inquiry.inquiryId] ?? inquiry.assigneeNote ?? "";
            return (
              <li key={inquiry.inquiryId} className="hc-surface-card flex flex-col gap-3 rounded-2xl p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-[16px] font-bold">
                    {inquiry.contactName}
                    <span className="ml-2 text-[13px] font-normal text-(--hc-muted)">
                      {inquiry.organizerType === "BUSINESS" ? "기업·단체" : "개인 행사"}
                    </span>
                  </p>
                  <span className="text-[12px] text-(--hc-muted)">{formatDateTime(inquiry.createdAt)}</span>
                </div>
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[13px]">
                  <dt className="text-(--hc-muted)">연락처</dt>
                  <dd className="break-all">
                    {inquiry.email}
                    {inquiry.phone ? ` · ${inquiry.phone}` : ""}
                  </dd>
                  <dt className="text-(--hc-muted)">참가 방식</dt>
                  <dd>
                    {inquiry.channels
                      .split(",")
                      .map((c) => CHANNEL_LABEL[c.trim()] ?? c.trim())
                      .join(" · ")}
                  </dd>
                  <dt className="text-(--hc-muted)">일정·인원</dt>
                  <dd>
                    {inquiry.expectedDate ?? "-"} · {inquiry.expectedCount != null ? `${inquiry.expectedCount}명` : "-"}
                  </dd>
                </dl>
                <p className="whitespace-pre-wrap rounded-xl bg-(--hc-surface-well) p-3 text-[13px]">{inquiry.message}</p>
                <div className="flex flex-wrap items-end gap-2">
                  <label className="flex flex-col gap-1 text-[13px]">
                    상태
                    <select
                      value={(busy?.id === inquiry.inquiryId && busy.status) || inquiry.status}
                      // disabled 로 잠그면 저장할 때마다 포커스를 잃는다. 저장 중에 또 고른 것은 save 가 버린다.
                      aria-disabled={busy !== null}
                      onChange={(e) => void save(inquiry, { status: e.target.value as InquiryStatus })}
                      className="hc-input h-11 rounded-xl border px-2 text-[14px] aria-disabled:opacity-50"
                    >
                      {(Object.keys(STATUS_LABEL) as InquiryStatus[]).map((s) => (
                        <option key={s} value={s}>
                          {STATUS_LABEL[s]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={() => onStartContract(inquiry)}
                    className="hc-button-secondary h-11 rounded-full px-4 text-[13px] font-semibold"
                  >
                    계약 만들기
                  </button>
                </div>
                <label className="flex flex-col gap-1 text-[13px]">
                  담당 메모
                  <textarea
                    id={`inquiry-note-${inquiry.inquiryId}`}
                    rows={2}
                    maxLength={1000}
                    value={note}
                    onChange={(e) => setNotes((prev) => ({ ...prev, [inquiry.inquiryId]: e.target.value }))}
                    className="hc-input rounded-xl border px-3 py-2 text-[14px]"
                  />
                </label>
                {notes[inquiry.inquiryId] !== undefined ? (
                  <button
                    type="button"
                    id={`inquiry-save-${inquiry.inquiryId}`}
                    aria-disabled={busy !== null}
                    onClick={() => void save(inquiry, { assigneeNote: note })}
                    className="hc-button-primary h-11 self-start rounded-full px-4 text-[13px] font-semibold aria-disabled:opacity-50"
                  >
                    {busy?.id === inquiry.inquiryId && !busy.status ? <Busy>저장 중</Busy> : "메모 저장"}
                  </button>
                ) : null}
                {busy?.id === inquiry.inquiryId && busy.status ? (
                  <p role="status" className="text-[13px] text-(--hc-muted)">
                    저장하는 중…
                  </p>
                ) : null}
                {notice?.at === inquiry.inquiryId ? <KindNotice notice={notice} /> : null}
              </li>
            );
          })}
        </ul>
      )}
    </AdminListBody>
  );
}
