"use client";

import { useCallback, useState } from "react";
import { IssuedInviteLink, LoadErrorRetry, useBusyRun, useLoad } from "@/components/studio/studioShared";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import {
  EVENT_PERMISSIONS,
  PERMISSION_LABEL,
  inviteEventCustomer,
  inviteLink,
  listEventGrants,
  listInvitations,
  removeEventGrant,
  revokeInvitation,
  updateEventGrant,
  type EventGrant,
  type EventPermission,
  type Invitation,
} from "@/lib/studio/accessApi";
import { STUDIO_TIMEZONE } from "@/lib/studio/eventTime";
import { Sentences } from "@/components/ui/Sentences";

const NO_INVITATIONS: Invitation[] = [];

function inviteExpiry(iso: string) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? null
    : `${date.toLocaleDateString("ko-KR", { month: "long", day: "numeric", timeZone: STUDIO_TIMEZONE })}까지`;
}

/** 고객에게 처음 줄 권한. 보기·내려받기 — 지우기와 한꺼번에 받기는 운영자가 골라서 준다. */
const DEFAULT_PERMISSIONS: EventPermission[] = ["VIEW_PHOTOS", "DOWNLOAD_PHOTOS"];

/** 누구에게 보낸 초대인지. 메모가 있으면 메모가, 없으면 준 권한이 알려 준다. */
function describeInvitation({ note, permissions, expiresAt }: Invitation) {
  const what = note?.trim() || (permissions ?? []).map((p) => PERMISSION_LABEL[p]).join("·");
  return ["아직 받지 않은 초대", what, inviteExpiry(expiresAt)].filter(Boolean).join(" · ");
}

/**
 * 행사 고객(ADR-0008 §2-2) — 신랑신부처럼 이 행사 사진만 보는 사람. 공간 멤버가 아니라서 공간의 다른 행사는
 * 모른다. 권한은 사진 보기·내려받기·한꺼번에 받기·지우기로 나뉘고, 행사 설정은 고객이 바꾸지 못한다.
 *
 * 초대받은 사람은 언제 초대받았든 이 행사의 사진을 모두 본다(2026-11-02 사용자 결정). 결혼식이 끝난 뒤 신랑신부를
 * 초대하는 일이 흔해서다. 그래서 링크를 건네는 일이 곧 사진 전체를 건네는 일이고, 그 사실을 만든 자리에서 말한다.
 */
export function StudioEventCustomers({
  eventId,
  invitationsWorkspaceId = null,
  onRemoved,
}: {
  eventId: string;
  /** 아직 받지 않은 초대를 볼 수 있으면 그 공간. 소유자·관리자만 볼 수 있어(서버 403) 그 밖에는 null 이고, 묻지도 않는다. */
  invitationsWorkspaceId?: string | null;
  /** 권한 행을 지운 뒤. 운영자 배정도 같은 행을 보므로 다시 받게 한다(행을 지우면 운영 권한도 함께 사라진다). */
  onRemoved: () => void;
}) {
  const {
    data: grants,
    setData: setGrants,
    error,
    load: loadGrants,
  } = useLoad(
    useCallback(() => listEventGrants(eventId), [eventId]),
    "행사 고객을 불러오지 못했어요.",
  );
  // 공간의 초대 목록에는 멤버 초대와 다른 행사의 초대도 섞여 온다. 이 행사의 고객 초대만 고른다.
  const {
    data: invitations,
    setData: setInvitations,
    error: invitationsError,
    load: loadInvitations,
  } = useLoad(
    useCallback(async () => {
      if (!invitationsWorkspaceId) return NO_INVITATIONS;
      const open = await listInvitations(invitationsWorkspaceId);
      return open.filter((i) => i.kind === "EVENT" && i.eventId === eventId && i.status === "OPEN");
    }, [eventId, invitationsWorkspaceId]),
    "보낸 초대를 불러오지 못했어요.",
  );
  const { busy, notice, setNotice, run } = useBusyRun();
  // 마지막 권한을 끄려 한 사람. 그 칸 아래에 왜 안 꺼지는지 적는다.
  const [lastPermissionOf, setLastPermissionOf] = useState<number | null>(null);
  const [permissions, setPermissions] = useState<EventPermission[]>(DEFAULT_PERMISSIONS);
  const [note, setNote] = useState("");
  const [issued, setIssued] = useState<{ invitationId: string; link: string } | null>(null);
  const [cancelling, setCancelling] = useState<Invitation | null>(null);
  const [confirm, setConfirm] = useState<EventGrant | null>(null);

  const toggle = (list: EventPermission[], p: EventPermission, on: boolean) =>
    EVENT_PERMISSIONS.filter((x) => (x === p ? on : list.includes(x)));

  if (error) return <LoadErrorRetry compact message={error} onRetry={() => void loadGrants()} />;
  if (!grants) return <p className="text-[13px] text-(--hc-muted)">행사 고객을 불러오는 중…</p>;

  return (
    <div className="flex flex-col gap-3">
      {notice ? (
        <p role="status" className="text-[13px]">
          <Sentences text={notice} />
        </p>
      ) : null}

      {grants.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {grants.map((grant) => (
            <li key={grant.grantId} className="hc-surface-well flex flex-col gap-2 rounded-2xl p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[14px] font-semibold">{grant.name}</span>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => setConfirm(grant)}
                  className="h-11 rounded-full px-3 text-[13px] text-(--hc-danger) disabled:opacity-50"
                >
                  권한 회수
                </button>
              </div>
              <fieldset className="flex flex-wrap gap-x-4" disabled={busy !== null}>
                <legend className="sr-only">{grant.name} 권한</legend>
                {EVENT_PERMISSIONS.map((p) => (
                  <label key={p} className="flex min-h-11 items-center gap-2 text-[13px]">
                    <input
                      type="checkbox"
                      className="size-5"
                      checked={grant.permissions.includes(p)}
                      onChange={(e) => {
                        const next = toggle(grant.permissions, p, e.target.checked);
                        // 하나도 없으면 권한 회수와 같다 — 그 길은 「권한 회수」로만 둔다.
                        setLastPermissionOf(next.length === 0 ? grant.grantId : null);
                        if (next.length === 0) return;
                        void run(
                          String(grant.grantId),
                          async () => {
                            const saved = await updateEventGrant(eventId, grant.grantId, next);
                            setGrants((prev) => prev?.map((g) => (g.grantId === saved.grantId ? saved : g)) ?? null);
                          },
                          "권한을 바꾸지 못했어요.",
                        );
                      }}
                    />
                    {PERMISSION_LABEL[p]}
                  </label>
                ))}
              </fieldset>
              {lastPermissionOf === grant.grantId ? (
                <p role="status" className="text-[13px]">
                  권한은 하나 이상 있어야 해요. 모두 빼려면 「권한 회수」를 눌러 주세요.
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[13px] text-(--hc-muted)">아직 사진 권한을 받은 사람이 없어요.</p>
      )}

      {invitationsError ? (
        <LoadErrorRetry compact message={invitationsError} onRetry={() => void loadInvitations()} />
      ) : invitations && invitations.length > 0 ? (
        <ul aria-label="아직 받지 않은 초대" className="flex flex-col gap-1 text-[13px]">
          {invitations.map((invitation) => (
            <li key={invitation.invitationId} className="flex items-center justify-between gap-2">
              <span className="min-w-0 break-words text-(--hc-muted)">{describeInvitation(invitation)}</span>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => setCancelling(invitation)}
                className="h-11 shrink-0 rounded-full px-3 text-(--hc-danger) disabled:opacity-50"
              >
                초대 취소
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="flex flex-col gap-2">
        <fieldset className="flex flex-wrap gap-x-4">
          <legend className="mb-1 text-[13px] font-semibold">초대할 분의 권한</legend>
          {EVENT_PERMISSIONS.map((p) => (
            <label key={p} className="flex min-h-11 items-center gap-2 text-[13px]">
              <input
                type="checkbox"
                className="size-5"
                checked={permissions.includes(p)}
                onChange={(e) => setPermissions(toggle(permissions, p, e.target.checked))}
              />
              {PERMISSION_LABEL[p]}
            </label>
          ))}
        </fieldset>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="studio-customer-note" className="text-[13px] font-semibold">
            메모 (선택)
          </label>
          <input
            id="studio-customer-note"
            className="hc-input h-11 rounded-xl border px-3 text-[14px]"
            value={note}
            maxLength={200}
            onChange={(e) => setNote(e.target.value)}
            placeholder="예: 신랑 측"
          />
        </div>
        <button
          type="button"
          disabled={busy !== null || permissions.length === 0}
          onClick={() =>
            void run(
              "invite",
              async () => {
                const created = await inviteEventCustomer(eventId, permissions, note.trim() || undefined);
                setIssued({
                  invitationId: created.invitationId,
                  link: inviteLink(window.location.origin, created.inviteToken),
                });
                setNote("");
                await loadInvitations();
              },
              "초대 링크를 만들지 못했어요.",
            )
          }
          className="hc-button-secondary h-11 self-start rounded-full px-4 text-[13px] font-semibold disabled:opacity-50"
        >
          {busy === "invite" ? "만드는 중…" : "고객 초대 링크 만들기"}
        </button>
        {issued ? (
          <IssuedInviteLink
            link={issued.link}
            hint="이 링크는 지금 한 번만 보여요. 7일 동안 한 사람이 한 번 쓸 수 있어요. 받은 분은 이 행사 사진을 이미 찍은 것까지 모두 봐요."
            onNotice={setNotice}
          />
        ) : null}
      </div>

      {cancelling && invitationsWorkspaceId ? (
        <ConfirmDialog
          title="이 초대를 취소할까요?"
          description={`${describeInvitation(cancelling)}. 보낸 링크로 더 들어올 수 없어요.`}
          confirmLabel="초대 취소"
          runningLabel="취소하는 중…"
          cancelLabel="그대로 두기"
          running={busy === cancelling.invitationId}
          destructive
          onClose={() => setCancelling(null)}
          onConfirm={async () => {
            const { invitationId } = cancelling;
            await run(
              invitationId,
              async () => {
                await revokeInvitation(invitationsWorkspaceId, invitationId);
                setInvitations((prev) => prev?.filter((i) => i.invitationId !== invitationId) ?? null);
                // 방금 만든 링크를 취소했으면 복사할 링크도 치운다.
                setIssued((prev) => (prev?.invitationId === invitationId ? null : prev));
              },
              "초대를 취소하지 못했어요.",
            );
            setCancelling(null);
          }}
        />
      ) : null}

      {confirm ? (
        <ConfirmDialog
          title={`${confirm.name}님의 사진 권한을 회수할까요?`}
          description={
            confirm.operations?.length
              ? "이 행사 사진을 더 보거나 내려받을 수 없고, 이 행사의 운영 권한도 함께 빠져요."
              : "이 행사 사진을 더 보거나 내려받을 수 없어요. 다시 주려면 새로 초대해야 해요."
          }
          confirmLabel="권한 회수"
          runningLabel="처리하는 중…"
          running={busy === String(confirm.grantId)}
          destructive
          onClose={() => setConfirm(null)}
          onConfirm={async () => {
            const grant = confirm;
            await run(
              String(grant.grantId),
              async () => {
                await removeEventGrant(eventId, grant.grantId);
                setGrants((prev) => prev?.filter((g) => g.grantId !== grant.grantId) ?? null);
                onRemoved();
              },
              "권한을 회수하지 못했어요.",
            );
            setConfirm(null);
          }}
        />
      ) : null}
    </div>
  );
}
