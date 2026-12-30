"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { LoadErrorRetry } from "@/components/studio/studioShared";
import { getUserFacingApiErrorMessage } from "@/lib/apiError";
import { listMembers, type Member } from "@/lib/studio/accessApi";
import { Sentences } from "@/components/ui/Sentences";

/**
 * 「공간의 운영 담당(OPERATOR)에게 권한을 준다」 화면 둘(행사 운영자 · 프로젝트 멤버)이 같이 쓰는 뼈대.
 * 운영 담당 목록과 지금 권한을 함께 받고, 사람마다 고친 값(draft)을 저장된 값(saved)과 견준다.
 * 카드 안(무엇을 고르고 어떻게 저장하나)은 화면마다 달라 호출부가 그린다.
 */
export function useOperatorGrants<G>(
  workspaceId: string,
  /** 지금 권한을 userId 로 묶어 돌려준다. `useCallback` 으로 고정해 넘긴다. */
  loadGrants: () => Promise<Record<string, G>>,
  fallback: string,
) {
  const [operators, setOperators] = useState<Member[] | null>(null);
  const [saved, setSaved] = useState<Record<string, G>>({});
  const [draft, setDraft] = useState<Record<string, G>>({});
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [members, current] = await Promise.all([listMembers(workspaceId), loadGrants()]);
      setOperators(members.filter((m) => m.role === "OPERATOR"));
      setSaved(current);
      setDraft(current);
      setError(null);
    } catch (cause) {
      setError(getUserFacingApiErrorMessage(cause, fallback));
    }
  }, [workspaceId, loadGrants, fallback]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 마운트 시 1회 원격 조회
    void load();
  }, [load]);

  return { operators, saved, setSaved, draft, setDraft, error, load };
}

/** 못 받음 · 받는 중 · 운영 담당 없음 · 목록. `children` 이 운영 담당 한 사람의 `<li>` 를 그린다. */
export function OperatorGrantList({
  error,
  onRetry,
  operators,
  target,
  notice,
  footnote,
  children,
}: {
  error: string | null;
  onRetry: () => void;
  operators: Member[] | null;
  /** 맡길 것 — 「이 행사를」「이 프로젝트를」. */
  target: "행사" | "프로젝트";
  notice: ReactNode;
  footnote: string;
  children: (operator: Member) => ReactNode;
}) {
  if (error) return <LoadErrorRetry compact message={error} onRetry={onRetry} />;
  if (!operators) return <p className="text-[13px] text-(--hc-muted)">불러오는 중…</p>;
  if (operators.length === 0) {
    return (
      <p className="text-[13px] text-(--hc-muted)">
        <Sentences
          text={`운영 담당 멤버가 없어요. 멤버를 「운영 담당」으로 초대하거나 역할을 바꾸면 이 ${target}를 맡길 수 있어요.`}
        />
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {notice}
      <ul className="flex flex-col gap-2">{operators.map(children)}</ul>
      <p className="text-[12px] text-(--hc-muted)">
        <Sentences text={footnote} />
      </p>
    </div>
  );
}

/** 권한 체크박스 한 줄 묶음. `disabled` 를 안 넘기면 칸에 속성을 달지 않는다(바깥 fieldset 이 잠그는 자리). */
export function GrantChecks<T extends string>({
  items,
  labels,
  value,
  disabled,
  onToggle,
}: {
  items: readonly T[];
  labels: Record<T, string>;
  value: readonly T[];
  disabled?: boolean;
  onToggle: (item: T, on: boolean) => void;
}) {
  return (
    <div className="flex flex-wrap gap-x-4">
      {items.map((item) => (
        <label key={item} className="flex min-h-11 items-center gap-2 text-[14px]">
          <input
            type="checkbox"
            className="size-5"
            checked={value.includes(item)}
            disabled={disabled}
            onChange={(e) => onToggle(item, e.target.checked)}
          />
          {labels[item]}
        </label>
      ))}
    </div>
  );
}
