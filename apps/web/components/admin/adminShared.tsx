"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { parseWholeNumber } from "@/components/studio/studioFormat";
import { LoadErrorRetry } from "@/components/studio/studioShared";
import { getApiErrorDetails, getUserFacingApiErrorMessage } from "@/lib/apiError";
import type { EntitlementTerms } from "@/lib/admin/cmsApi";
import type { EntitlementFeature } from "@/lib/studio/usageApi";
import { useCheckOnLeave } from "@/hooks/useCheckOnLeave";

export const FEATURE_LABEL: Record<EntitlementFeature, string> = {
  CUSTOM_THEME: "행사 화면 디자인",
  WHITE_LABEL: "하루컷 표시 숨기기",
  BULK_DOWNLOAD: "사진 묶음 받기",
};

const FEATURES = Object.keys(FEATURE_LABEL) as EntitlementFeature[];

/** CMS 오류 문구. 403 은 플랫폼 관리자가 아니라는 뜻이다(고객 공간의 관리자 역할과 다르다). */
export function adminErrorMessage(cause: unknown, fallback: string) {
  const { status } = getApiErrorDetails(cause);
  if (status === 403) return "플랫폼 관리자만 쓸 수 있어요.";
  return getUserFacingApiErrorMessage(cause, fallback);
}

/** 공간을 부르는 말. 서버가 이름을 주면 이름, 없으면 ID 다. */
export function workspaceLabel(item: { workspaceId: string; workspaceName?: string | null }) {
  return item.workspaceName?.trim() || item.workspaceId;
}

export function formatDateTime(iso?: string | null) {
  if (!iso) return "-";
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? "-"
    : date.toLocaleString("ko-KR", { year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** 숫자 칸 값 → 0 이상의 정수. 비었거나 정수가 아니면 undefined(서버 기본값). 지수 표기 처리는 parseWholeNumber 주석. */
export function optionalInt(value: string): number | undefined {
  return parseWholeNumber(value);
}

/**
 * 숫자 칸에 무언가 적었는데 0 이상의 정수가 아닌가(예: -1000, 1.5). 빈칸과 구분한다 — 빈칸은 「서버 기본값」이지만
 * 잘못 적은 값을 빈칸처럼 빼고 보내면 입력 오류를 아무도 알리지 못한다(Codex #546).
 */
export function isInvalidNumber(value: string, min = 0): boolean {
  if (!value.trim()) return false;
  const n = optionalInt(value);
  return n === undefined || n < min;
}

export const INVALID_NUMBER_MESSAGE = "0 이상의 정수로 적어 주세요.";

export type TermsDraft = {
  composeQuota: string;
  retentionDays: string;
  maxBoothDevices: string;
  maxLiveEvents: string;
  features: EntitlementFeature[];
};

export const EMPTY_TERMS: TermsDraft = {
  composeQuota: "",
  retentionDays: "",
  maxBoothDevices: "",
  maxLiveEvents: "",
  features: [],
};

export function termsOf(draft: TermsDraft): EntitlementTerms | null {
  const composeQuota = optionalInt(draft.composeQuota);
  if (composeQuota === undefined) return null;
  // 선택 칸이라도 잘못 적었으면 빼고 보내지 않는다 — 조건을 만들지 않고 칸에 오류를 보인다.
  if (
    isInvalidNumber(draft.retentionDays, 1) ||
    isInvalidNumber(draft.maxBoothDevices) ||
    isInvalidNumber(draft.maxLiveEvents)
  ) {
    return null;
  }
  const retentionDays = optionalInt(draft.retentionDays);
  const maxBoothDevices = optionalInt(draft.maxBoothDevices);
  const maxLiveEvents = optionalInt(draft.maxLiveEvents);
  return {
    composeQuota,
    ...(retentionDays ? { retentionDays } : {}),
    ...(maxBoothDevices !== undefined ? { maxBoothDevices } : {}),
    ...(maxLiveEvents !== undefined ? { maxLiveEvents } : {}),
    features: draft.features,
  };
}

export function describeTerms(terms: EntitlementTerms) {
  return [
    `합성 ${terms.composeQuota.toLocaleString("ko-KR")}장`,
    terms.retentionDays ? `보관 ${terms.retentionDays}일` : null,
    terms.maxBoothDevices !== undefined ? `부스 ${terms.maxBoothDevices}대` : null,
    terms.maxLiveEvents !== undefined ? `동시 운영 ${terms.maxLiveEvents}개` : null,
    ...(terms.features ?? []).map((f) => FEATURE_LABEL[f] ?? f),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** 계약과 수동 부여가 같은 이용권 조건을 쓴다(백엔드 EntitlementTerms). */
export function TermsFields({ value, onChange }: { value: TermsDraft; onChange: (next: TermsDraft) => void }) {
  const { typing, watch } = useCheckOnLeave();
  const number = (key: Exclude<keyof TermsDraft, "features">, label: string, required = false, min = 0) => {
    const wrong = typing !== key && isInvalidNumber(value[key], min);
    return (
    <label className="flex flex-col gap-1 text-[13px]" {...watch}>
      <span>
        {label}
        <FieldTag required={required} />
      </span>
      <input
        type="number"
        name={key}
        min={min}
        inputMode="numeric"
        required={required}
        aria-invalid={wrong || undefined}
        value={value[key]}
        onChange={(e) => onChange({ ...value, [key]: e.target.value })}
        className="hc-input h-11 rounded-xl border px-3 text-[14px]"
      />
      {wrong ? (
        <span className="text-[12px] text-(--hc-danger)">{min > 0 ? `${min} 이상의 정수로 적어 주세요.` : INVALID_NUMBER_MESSAGE}</span>
      ) : null}
    </label>
    );
  };
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 text-[14px] font-semibold">이용권 조건</legend>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {number("composeQuota", "합성 한도(장)", true)}
        {number("retentionDays", "보관 일수 상한", false, 1)}
        {number("maxBoothDevices", "부스 기기 수")}
        {number("maxLiveEvents", "동시 운영 행사")}
      </div>
      <div className="flex flex-wrap gap-x-4">
        {FEATURES.map((feature) => (
          <label key={feature} className="flex min-h-11 items-center gap-2 text-[14px]">
            <input
              type="checkbox"
              className="size-5"
              checked={value.features.includes(feature)}
              onChange={(e) =>
                onChange({
                  ...value,
                  features: e.target.checked ? [...value.features, feature] : value.features.filter((f) => f !== feature),
                })
              }
            />
            {FEATURE_LABEL[feature]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function TextField({
  label,
  value,
  onChange,
  required = false,
  type = "text",
  maxLength,
  help,
  error,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  type?: "text" | "datetime-local" | "number";
  maxLength?: number;
  help?: string;
  /** 칸 아래에 보일 입력 오류. 있으면 aria-invalid 도 건다. 치는 동안에는 숨기고 칸을 떠날 때 보인다. */
  error?: string;
}) {
  const { typing, watch } = useCheckOnLeave();
  const shownError = typing === null ? error : undefined;
  return (
    <label className="flex min-w-0 flex-col gap-1 text-[13px]" {...watch}>
      <span>
        {label}
        <FieldTag required={required} />
      </span>
      <input
        type={type}
        inputMode={type === "number" ? "numeric" : undefined}
        required={required}
        maxLength={maxLength}
        value={value}
        aria-invalid={shownError ? true : undefined}
        onChange={(e) => onChange(e.target.value)}
        className="hc-input h-11 w-full rounded-xl border px-3 text-[14px]"
      />
      {help ? <span className="text-[12px] text-(--hc-muted)">{help}</span> : null}
      {shownError ? <span className="text-[12px] text-(--hc-danger)">{shownError}</span> : null}
    </label>
  );
}

/** 칸 이름 뒤 꼬리표 — 필수는 빨간 `*`, 아니면 「(선택)」. */
export function FieldTag({ required }: { required: boolean }) {
  return required ? <span className="ml-1 text-(--hc-danger)">*</span> : <span className="ml-1 text-(--hc-muted)">(선택)</span>;
}

/** 목록 카드 머리의 상태 알약. */
export function StatusPill({ children }: { children: ReactNode }) {
  return <span className="rounded-full bg-(--hc-surface-well) px-3 py-1 text-[12px] font-semibold">{children}</span>;
}

/** 「새로 만들기」 버튼 ↔ 펼친 폼. 폼은 제출 버튼과 「닫기」 한 줄로 끝난다. `label` 이 여는 버튼 글자이자 폼 이름이다. */
export function AdminToggleForm({
  label,
  open,
  onOpen,
  onClose,
  onSubmit,
  submitLabel,
  submitDisabled,
  notice,
  children,
}: {
  label: string;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  onSubmit: () => void;
  submitLabel: ReactNode;
  submitDisabled: boolean;
  /** 제출 결과. 펼친 폼에서는 제출 버튼 위, 접힌 뒤에는 여는 버튼 아래에 뜬다. */
  notice?: ReactNode;
  children: ReactNode;
}) {
  if (!open) {
    return (
      <div className="flex flex-col gap-2">
        <button type="button" onClick={onOpen} className="hc-button-secondary h-11 self-start rounded-full px-4 text-[13px] font-semibold">
          {label}
        </button>
        {notice}
      </div>
    );
  }
  return (
    <form
      aria-label={label}
      className="hc-surface-card flex flex-col gap-4 rounded-2xl p-4"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      {children}
      {notice}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={submitDisabled}
          className="hc-button-primary h-11 rounded-full px-5 text-[14px] font-semibold disabled:opacity-50"
        >
          {submitLabel}
        </button>
        <button type="button" onClick={onClose} className="h-11 rounded-full px-4 text-[14px]">
          닫기
        </button>
      </div>
    </form>
  );
}

/**
 * 목록 자리 — 못 받음 · 받는 중 · 비었음 · 목록. 상태가 두 가지 이상 섞여 있으면 상태로 거르는 칸을 목록 위에 둔다.
 */
export function AdminListBody<S extends string, T extends { status: S }>({
  error,
  onRetry,
  items,
  emptyText,
  statusLabels,
  keep,
  children,
}: {
  error: string | null;
  onRetry: () => void;
  items: T[] | null;
  emptyText: string;
  statusLabels: Record<S, string>;
  /** 거르기에 안 맞아도 남길 줄. 방금 상태를 바꾼 줄이 결과를 알리기도 전에 사라지지 않게 한다. */
  keep?: (item: T) => boolean;
  children: (items: T[]) => ReactNode;
}) {
  const [status, setStatus] = useState<S | "">("");
  if (error) return <LoadErrorRetry message={error} onRetry={onRetry} />;
  if (!items) return <p className="text-[13px] text-(--hc-muted)">불러오는 중…</p>;
  if (items.length === 0) return <p className="text-[14px] text-(--hc-muted)">{emptyText}</p>;

  const present = (Object.keys(statusLabels) as S[]).filter((s) => s === status || items.some((item) => item.status === s));
  const shown = status ? items.filter((item) => item.status === status || keep?.(item)) : items;
  return (
    <div className="flex flex-col gap-3">
      {present.length > 1 ? (
        <select
          aria-label="상태로 거르기"
          value={status}
          onChange={(e) => setStatus(e.target.value as S | "")}
          className="hc-input h-11 self-start rounded-xl border px-2 text-[14px]"
        >
          <option value="">모든 상태</option>
          {present.map((s) => (
            <option key={s} value={s}>
              {statusLabels[s]}
            </option>
          ))}
        </select>
      ) : null}
      {shown.length > 0 ? children(shown) : <p className="text-[14px] text-(--hc-muted)">이 상태인 항목이 없어요.</p>}
    </div>
  );
}
