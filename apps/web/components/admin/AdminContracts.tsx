"use client";

import { useState } from "react";
import { KindNotice, useLoad, type KindNoticeValue } from "@/components/studio/studioShared";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { getApiErrorDetails } from "@/lib/apiError";
import { AdminSearchField, WorkspaceIdField } from "@/components/admin/AdminSearchField";
import {
  AdminListBody,
  AdminToggleForm,
  EMPTY_TERMS,
  FieldTag,
  StatusPill,
  TermsFields,
  TextField,
  adminErrorMessage,
  describeTerms,
  formatDateTime,
  INVALID_NUMBER_MESSAGE,
  isInvalidNumber,
  optionalInt,
  termsOf,
  workspaceLabel,
  type TermsDraft,
} from "@/components/admin/adminShared";
import {
  changeContractStatus,
  createContract,
  listContracts,
  verifyContractPayment,
  type Contract,
  type ContractStatus,
  type EntitlementScope,
  type PaymentEvidence,
} from "@/lib/admin/cmsApi";
import { withRequestDeadline } from "@/lib/requestDeadline";
import { toServerDateTime } from "@/lib/studio/eventTime";
import { Sentences } from "@/components/ui/Sentences";
import { Busy } from "@/components/ui/Busy";

const STATUS_LABEL: Record<ContractStatus, string> = {
  DRAFT: "초안",
  ACTIVE: "적용 중",
  ENDED: "종료",
  CANCELLED: "취소",
};

const EVIDENCE_LABEL: Record<PaymentEvidence["kind"], string> = {
  BANK_TRANSFER: "계좌 입금",
  PORTONE: "PortOne 결제",
  OTHER: "기타",
};

/** 상태마다 고를 수 있는 다음 상태(백엔드 전이 규칙과 같다 — 그 밖은 409 ENT-003). */
const TRANSITIONS: Record<ContractStatus, Array<{ to: ContractStatus; label: string; title: string; description: string; destructive?: boolean }>> = {
  DRAFT: [
    {
      to: "ACTIVE",
      label: "적용하기",
      title: "이 계약을 적용할까요?",
      description: "계약 조건대로 이용권이 생기고, 그 공간(또는 행사)이 바로 게시·촬영에 쓸 수 있어요.",
    },
    { to: "CANCELLED", label: "취소", title: "이 계약을 취소할까요?", description: "이용권이 생기지 않아요. 되돌릴 수 없어요.", destructive: true },
  ],
  ACTIVE: [
    {
      to: "ENDED",
      label: "종료",
      title: "이 계약을 지금 끝낼까요?",
      description: "계약을 다 이행해 마칠 때 골라요. 이용권이 지금 끝나 새 게시·촬영을 받지 않아요. 이미 접수된 합성은 그대로 마무리돼요. 되돌릴 수 없어요.",
      destructive: true,
    },
    {
      to: "CANCELLED",
      label: "취소",
      title: "이 계약을 취소할까요?",
      description: "잘못 만들었거나 무효가 된 계약일 때 골라요. 이용권이 지금 끝나 새 게시·촬영을 받지 않아요. 이미 접수된 합성은 그대로 마무리돼요. 되돌릴 수 없어요.",
      destructive: true,
    },
  ],
  ENDED: [],
  CANCELLED: [],
};

function eventIdsOf(text: string) {
  return text
    .split(/[\s,]+/)
    .map((id) => id.trim())
    .filter(Boolean);
}

/** 상태 전이 요청 상한. 확인 창은 요청이 끝나야 닫히므로 반드시 끝나게 한다(ConfirmDialog 주석). */
const ACTION_DEADLINE_MS = 20_000;

type Draft = {
  workspaceId: string;
  contractorName: string;
  scope: EntitlementScope;
  eventIds: string;
  amount: string;
  startsAt: string;
  endsAt: string;
  evidenceKind: PaymentEvidence["kind"] | "";
  evidenceReference: string;
  terms: TermsDraft;
};

const EMPTY_DRAFT: Draft = {
  workspaceId: "",
  contractorName: "",
  scope: "WORKSPACE",
  eventIds: "",
  amount: "",
  startsAt: "",
  endsAt: "",
  evidenceKind: "",
  evidenceReference: "",
  terms: EMPTY_TERMS,
};

/** 계약 — DRAFT 로 만들고 ACTIVE 로 바꾸면 이용권이 생긴다. 결제를 꾸미지 않는다: 근거는 참조만 남긴다. */
export function AdminContracts({
  prefill,
  onContractChanged,
}: {
  prefill: { contractorName: string; nonce: number } | null;
  /** 계약 상태가 바뀌었다 — 적용하면 이용권이 생기고, 끝내면 이용권이 끝난다. 부모가 이용권 목록을 다시 받게 한다. */
  onContractChanged: () => void;
}) {
  const { data: items, setData: setItems, error, load } = useLoad(listContracts, "계약을 불러오지 못했어요.", adminErrorMessage);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [creating, setCreating] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  // 결과는 누른 자리에 답한다. at 은 새 계약 폼("form")이거나 그 계약의 ID 다.
  const [notice, setNotice] = useState<(KindNoticeValue & { at: string }) | null>(null);
  const [pending, setPending] = useState<{ contract: Contract; to: (typeof TRANSITIONS)[ContractStatus][number] } | null>(null);
  const [running, setRunning] = useState(false);
  const [appliedPrefill, setAppliedPrefill] = useState<number | null>(null);

  // 아무것도 더 적지 않은 초안. 이것과 다르면 쓰던 초안이다.
  const [untouched, setUntouched] = useState<Draft>(EMPTY_DRAFT);
  const [replacing, setReplacing] = useState<string | null>(null);
  const startFrom = (contractorName: string) => {
    const next = { ...EMPTY_DRAFT, contractorName };
    setDraft(next);
    setUntouched(next);
    setFormOpen(true);
    setNotice(null);
  };

  // 문의에서 「계약 만들기」로 넘어오면 계약자 이름을 채워 새 계약 칸을 연다.
  if (prefill && prefill.nonce !== appliedPrefill) {
    setAppliedPrefill(prefill.nonce);
    // 쓰던 초안이 있으면 지우기 전에 묻는다. 문의에서 채운 이름만 있는 초안은 쓰던 것으로 보지 않는다.
    if (JSON.stringify(draft) === JSON.stringify(untouched)) startFrom(prefill.contractorName);
    else {
      setFormOpen(true);
      setReplacing(prefill.contractorName);
    }
  }

  const terms = termsOf(draft.terms);
  const startsAt = toServerDateTime(draft.startsAt);
  const endsAt = toServerDateTime(draft.endsAt);
  const eventIds = eventIdsOf(draft.eventIds);
  const evidencePartial = Boolean(draft.evidenceKind) !== Boolean(draft.evidenceReference.trim());
  const amountInvalid = isInvalidNumber(draft.amount);
  const canCreate =
    Boolean(draft.workspaceId.trim() && draft.contractorName.trim() && startsAt && endsAt && terms) &&
    (draft.scope === "WORKSPACE" || eventIds.length > 0) &&
    !evidencePartial &&
    !amountInvalid;

  const create = async () => {
    if (!canCreate || !terms || !startsAt || !endsAt) return;
    setCreating(true);
    setNotice(null);
    try {
      const amount = optionalInt(draft.amount);
      const created = await createContract({
        workspaceId: draft.workspaceId.trim(),
        contractorName: draft.contractorName.trim(),
        scope: draft.scope,
        ...(draft.scope === "EVENT" ? { eventIds } : {}),
        ...(amount !== undefined ? { amount, currency: "KRW" } : {}),
        startsAt,
        endsAt,
        ...(draft.evidenceKind ? { paymentEvidence: { kind: draft.evidenceKind, reference: draft.evidenceReference.trim() } } : {}),
        entitlement: terms,
      });
      setItems((prev) => [created, ...(prev ?? [])]);
      setDraft(EMPTY_DRAFT);
      setUntouched(EMPTY_DRAFT);
      setFormOpen(false);
      setNotice({ at: "form", kind: "ok", text: "계약을 초안으로 만들었어요. 「적용하기」를 누르면 이용권이 생겨요." });
    } catch (cause) {
      setNotice({
        at: "form",
        kind: "error",
        text:
          // 같은 PortOne 결제 번호를 다시 쓰면 400 GEN-002 — 일반 입력 오류 문구만으로는 이유를 알 수 없다.
          getApiErrorDetails(cause).code === "GEN-002" && draft.evidenceKind === "PORTONE"
            ? "계약을 만들지 못했어요. 같은 PortOne 결제 번호로 만든 계약이 이미 있는지 확인해 주세요."
            : adminErrorMessage(cause, "계약을 만들지 못했어요."),
      });
    } finally {
      setCreating(false);
    }
  };

  const [verifying, setVerifying] = useState<string | null>(null);
  const verifyPayment = async (contract: Contract) => {
    setVerifying(contract.contractId);
    setNotice(null);
    try {
      const updated = await withRequestDeadline(ACTION_DEADLINE_MS, (signal) =>
        verifyContractPayment(contract.contractId, signal),
      );
      setItems((prev) => (prev ?? []).map((c) => (c.contractId === updated.contractId ? updated : c)));
      setNotice(
        updated.paymentVerifiedAt
          ? { at: contract.contractId, kind: "ok", text: "결제를 확인했어요." }
          : { at: contract.contractId, kind: "error", text: "결제를 아직 확인하지 못했어요. 잠시 후 다시 시도해 주세요." },
      );
    } catch (cause) {
      setNotice({
        at: contract.contractId,
        kind: "error",
        text:
          getApiErrorDetails(cause).code === "GEN-002"
            ? "결제를 확인하지 못했어요. 결제 번호·상점·금액이 계약과 맞는지, PortOne 연동이 켜져 있는지 확인해 주세요."
            : adminErrorMessage(cause, "결제를 확인하지 못했어요."),
      });
    } finally {
      setVerifying(null);
    }
  };

  const transition = async () => {
    if (!pending) return;
    setRunning(true);
    try {
      const updated = await withRequestDeadline(ACTION_DEADLINE_MS, (signal) =>
        changeContractStatus(pending.contract.contractId, pending.to.to, signal),
      );
      setItems((prev) => (prev ?? []).map((c) => (c.contractId === updated.contractId ? updated : c)));
      setNotice({ at: updated.contractId, kind: "ok", text: `계약을 「${STATUS_LABEL[updated.status]}」으로 바꿨어요.` });
      onContractChanged();
    } catch (cause) {
      setNotice({ at: pending.contract.contractId, kind: "error", text: adminErrorMessage(cause, "계약 상태를 바꾸지 못했어요.") });
      // 다른 곳이 먼저 바꿨을 수 있다(ENT-003) — 목록을 맞춘다.
      void load();
    } finally {
      setRunning(false);
      setPending(null);
    }
  };

  const set = (patch: Partial<Draft>) => setDraft((prev) => ({ ...prev, ...patch }));

  return (
    <div className="flex flex-col gap-4">
      <AdminToggleForm
        label="새 계약"
        open={formOpen}
        onOpen={() => setFormOpen(true)}
        onClose={() => setFormOpen(false)}
        onSubmit={() => void create()}
        submitLabel={creating ? <Busy>만드는 중</Busy> : "초안으로 만들기"}
        submitDisabled={!canCreate || creating}
        notice={notice?.at === "form" ? <KindNotice notice={notice} /> : null}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <WorkspaceIdField value={draft.workspaceId} onChange={(workspaceId) => set({ workspaceId })} />
          <TextField label="계약자" value={draft.contractorName} onChange={(v) => set({ contractorName: v })} required maxLength={100} />
          <TextField label="시작" type="datetime-local" value={draft.startsAt} onChange={(v) => set({ startsAt: v })} required help="한국 시간" />
          <TextField label="끝" type="datetime-local" value={draft.endsAt} onChange={(v) => set({ endsAt: v })} required help="한국 시간" />
          <TextField
            label="금액(원)"
            type="number"
            value={draft.amount}
            onChange={(v) => set({ amount: v })}
            error={amountInvalid ? INVALID_NUMBER_MESSAGE : undefined}
            // 숫자 칸은 쉼표를 받지 않는다. 자릿수를 잘못 읽기 쉬운 값이라 읽기 좋은 꼴을 바로 아래에 보여 준다.
            help={!amountInvalid && optionalInt(draft.amount) !== undefined ? `${optionalInt(draft.amount)!.toLocaleString("ko-KR")}원` : undefined}
          />
        </div>
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-[14px] font-semibold">적용 범위</legend>
          {(
            [
              ["WORKSPACE", "공간의 모든 행사"],
              ["EVENT", "고른 행사만"],
            ] as const
          ).map(([scope, label]) => (
            <label key={scope} className="flex min-h-11 items-center gap-2 text-[14px]">
              <input type="radio" name="contract-scope" className="size-5" checked={draft.scope === scope} onChange={() => set({ scope })} />
              {label}
            </label>
          ))}
          {draft.scope === "EVENT" ? (
            <>
              <TextField label="행사 ID" value={draft.eventIds} onChange={(v) => set({ eventIds: v })} required help="여러 개면 쉼표로 나눠요." />
              <AdminSearchField
                kind="event"
                pickedIds={eventIds}
                onPick={(ev) =>
                  setDraft((prev) => ({
                    ...prev,
                    // 행사 범위 계약도 그 행사가 속한 공간 ID 가 필요하다. 비었으면 채운다.
                    workspaceId: prev.workspaceId.trim() || ev.workspaceId,
                    eventIds: eventIdsOf(prev.eventIds).includes(ev.eventId)
                      ? prev.eventIds
                      : [...eventIdsOf(prev.eventIds), ev.eventId].join(", "),
                  }))
                }
              />
            </>
          ) : null}
        </fieldset>
        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="mb-1 text-[14px] font-semibold">결제·입금 근거</legend>
          <label className="flex flex-col gap-1 text-[13px]">
            <span>
              종류
                <FieldTag required={false} />
            </span>
            <select
              value={draft.evidenceKind}
              onChange={(e) => set({ evidenceKind: e.target.value as Draft["evidenceKind"] })}
              className="hc-input h-11 rounded-xl border px-2 text-[14px]"
            >
              <option value="">없음</option>
              {(Object.keys(EVIDENCE_LABEL) as PaymentEvidence["kind"][]).map((kind) => (
                <option key={kind} value={kind}>
                  {EVIDENCE_LABEL[kind]}
                </option>
              ))}
            </select>
          </label>
          <TextField label="참조(입금자명·결제 번호 등)" value={draft.evidenceReference} onChange={(v) => set({ evidenceReference: v })} maxLength={200} />
          {evidencePartial ? <p className="text-[12px] text-(--hc-danger) sm:col-span-2">종류와 참조를 함께 적어 주세요.</p> : null}
        </fieldset>
        <TermsFields value={draft.terms} onChange={(t) => set({ terms: t })} />
      </AdminToggleForm>

      <AdminListBody
        error={error}
        onRetry={() => void load()}
        items={items}
        emptyText="아직 계약이 없어요."
        statusLabels={STATUS_LABEL}
        keep={(contract) => contract.contractId === notice?.at}
      >
        {(items) => (
          <ul className="flex flex-col gap-3">
            {items.map((contract) => (
              <li key={contract.contractId} className="hc-surface-card flex flex-col gap-2 rounded-2xl p-4 text-[13px]">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-[16px] font-bold">{contract.contractorName}</p>
                  <StatusPill>{STATUS_LABEL[contract.status]}</StatusPill>
                </div>
                <p className="text-(--hc-muted)">
                  공간 {workspaceLabel(contract)}
                  {contract.scope === "EVENT" ? ` · 행사 ${(contract.eventIds ?? []).join(", ")}` : " · 공간 전체"}
                </p>
                <p>
                  {formatDateTime(contract.startsAt)} ~ {formatDateTime(contract.endsAt)}
                  {contract.amount != null ? ` · ${contract.amount.toLocaleString("ko-KR")}${contract.currency === "KRW" || !contract.currency ? "원" : ` ${contract.currency}`}` : ""}
                </p>
                <p>{describeTerms(contract.entitlement)}</p>
                {contract.paymentEvidence ? (
                  <p className="text-(--hc-muted)">
                    결제·입금 근거: {EVIDENCE_LABEL[contract.paymentEvidence.kind] ?? contract.paymentEvidence.kind} · {contract.paymentEvidence.reference}
                    {contract.paymentEvidence.kind === "PORTONE"
                      ? contract.paymentVerifiedAt
                        ? ` · 결제 확인됨(${formatDateTime(contract.paymentVerifiedAt)})`
                        : " · 결제 확인 전"
                      : ""}
                  </p>
                ) : null}
                {contract.paymentEvidence?.kind === "PORTONE" && !contract.paymentVerifiedAt ? (
                  <button
                    type="button"
                    disabled={verifying !== null}
                    onClick={() => void verifyPayment(contract)}
                    className="hc-button-secondary h-11 self-start rounded-full px-4 font-semibold disabled:opacity-50"
                  >
                    {verifying === contract.contractId ? <Busy>확인 중</Busy> : "결제 다시 확인"}
                  </button>
                ) : null}
                {TRANSITIONS[contract.status].length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {TRANSITIONS[contract.status].map((t) => (
                      <button
                        key={t.to}
                        type="button"
                        onClick={() => setPending({ contract, to: t })}
                        className={
                          t.destructive
                            ? "h-11 rounded-full border border-(--hc-danger-border) px-4 font-semibold text-(--hc-danger)"
                            : "hc-button-primary h-11 rounded-full px-4 font-semibold"
                        }
                      >
                        {t.label}
                      </button>
                    ))}
                    {/* 두 버튼의 결과가 같아 보여서 고를 기준을 적는다. 다른 것은 기록에 남는 이유다. */}
                    {contract.status === "ACTIVE" ? (
                      <p className="w-full text-[12px] text-(--hc-muted)">
                        <Sentences text="둘 다 이용권을 지금 끝내요. 다 이행해 마쳤으면 종료, 잘못 만들었거나 무효가 됐으면 취소를 골라요." />
                      </p>
                    ) : null}
                  </div>
                ) : null}
                {notice?.at === contract.contractId ? <KindNotice notice={notice} /> : null}
              </li>
            ))}
          </ul>
        )}
      </AdminListBody>

      {replacing !== null ? (
        <ConfirmDialog
          title="쓰던 계약 초안을 지울까요?"
          description={`적어 둔 내용은 사라지고, ${replacing}님 문의로 새로 시작해요.`}
          confirmLabel="지우고 새로 쓰기"
          cancelLabel="쓰던 초안 계속"
          running={false}
          destructive
          onClose={() => setReplacing(null)}
          onConfirm={() => {
            startFrom(replacing);
            setReplacing(null);
          }}
        />
      ) : null}

      {pending ? (
        <ConfirmDialog
          title={pending.to.title}
          description={pending.to.description}
          confirmLabel={pending.to.label}
          runningLabel="바꾸는 중"
          running={running}
          destructive={pending.to.destructive}
          onClose={() => setPending(null)}
          onConfirm={() => void transition()}
        />
      ) : null}
    </div>
  );
}
