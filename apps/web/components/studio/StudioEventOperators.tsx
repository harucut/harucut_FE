"use client";

import { useCallback, useState } from "react";
import { GrantChecks, OperatorGrantList, useOperatorGrants } from "@/components/studio/operatorGrants";
import { getUserFacingApiErrorMessage } from "@/lib/apiError";
import {
  EVENT_OPERATIONS,
  OPERATION_LABEL,
  assignEventOperator,
  listEventGrants,
  type EventOperation,
} from "@/lib/studio/accessApi";
import { Sentences } from "@/components/ui/Sentences";

/**
 * 행사 운영자 배정(ADR-0009 §3, P3-2). OWNER·ADMIN 이 공간의 운영 담당(OPERATOR)에게 이 행사의 운영 권한을 준다.
 * 사진 권한은 따로다 — 운영을 맡겨도 사진은 자동으로 열리지 않는다(「행사 고객」에서 사진 권한을 준다).
 * 프로젝트 멤버로 받은 권한은 여기서 보이지 않고 빼지도 못한다(프로젝트에서 관리).
 */
export function StudioEventOperators({
  eventId,
  workspaceId,
  onSaved,
}: {
  eventId: string;
  workspaceId: string;
  /** 저장한 뒤. 같은 권한 행을 보는 「행사 고객」이 다시 받게 한다. */
  onSaved: () => void;
}) {
  const {
    operators,
    saved: assigned,
    setSaved: setAssigned,
    draft,
    setDraft,
    error,
  } = useOperatorGrants(
    workspaceId,
    useCallback(async () => {
      const current: Record<string, EventOperation[]> = {};
      for (const grant of await listEventGrants(eventId)) {
        if (grant.operations?.length) current[grant.userId] = grant.operations;
      }
      return current;
    }, [eventId]),
    "운영자를 불러오지 못했어요.",
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const save = async (userId: string) => {
    setBusy(userId);
    setNotice(null);
    try {
      const operations = EVENT_OPERATIONS.filter((op) => (draft[userId] ?? []).includes(op));
      const grant = await assignEventOperator(eventId, userId, operations);
      const next = grant.operations ?? operations;
      setAssigned((prev) => ({ ...prev, [userId]: next }));
      setDraft((prev) => ({ ...prev, [userId]: next }));
      setNotice(next.length ? "운영 권한을 저장했어요." : "운영 권한을 뺐어요.");
      onSaved();
    } catch (cause) {
      setNotice(getUserFacingApiErrorMessage(cause, "운영 권한을 저장하지 못했어요."));
    } finally {
      setBusy(null);
    }
  };

  return (
    <OperatorGrantList
      error={error}
      operators={operators}
      target="행사"
      notice={
        notice ? (
          <p role="status" className="text-[13px]">
            <Sentences text={notice} />
          </p>
        ) : null
      }
      footnote="사진 권한은 따로 줘요. 프로젝트 멤버로 받은 권한은 프로젝트에서 관리해요."
    >
      {(operator) => {
        const value = draft[operator.userId] ?? [];
        const changed =
          JSON.stringify([...value].sort()) !== JSON.stringify([...(assigned[operator.userId] ?? [])].sort());
        return (
          <li key={operator.userId} className="hc-surface-card flex flex-col gap-2 rounded-2xl p-3">
            <p className="text-[14px] font-semibold">{operator.name}</p>
            <GrantChecks
              items={EVENT_OPERATIONS}
              labels={OPERATION_LABEL}
              value={value}
              disabled={busy !== null}
              onToggle={(op, on) =>
                setDraft((prev) => ({
                  ...prev,
                  [operator.userId]: on ? [...value, op] : value.filter((v) => v !== op),
                }))
              }
            />
            {changed ? (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void save(operator.userId)}
                className="hc-button-primary h-11 self-start rounded-full px-4 text-[13px] font-semibold disabled:opacity-50"
              >
                {busy === operator.userId ? "저장하는 중…" : "저장"}
              </button>
            ) : null}
          </li>
        );
      }}
    </OperatorGrantList>
  );
}
