"use client";

import { useCallback } from "react";
import { GrantChecks, OperatorGrantList, useOperatorGrants } from "@/components/studio/operatorGrants";
import { useBusyRun } from "@/components/studio/studioShared";
import {
  EVENT_OPERATIONS,
  EVENT_PERMISSIONS,
  OPERATION_LABEL,
  PERMISSION_LABEL,
  type EventOperation,
  type EventPermission,
} from "@/lib/studio/accessApi";
import { listProjectMembers, putProjectMember, removeProjectMember } from "@/lib/studio/projectsApi";
import { Sentences } from "@/components/ui/Sentences";
import { Busy } from "@/components/ui/Busy";

type Grant = { operations: EventOperation[]; permissions: EventPermission[] };

const EMPTY: Grant = { operations: [], permissions: [] };

const same = (a: Grant, b: Grant) =>
  JSON.stringify([[...a.operations].sort(), [...a.permissions].sort()]) ===
  JSON.stringify([[...b.operations].sort(), [...b.permissions].sort()]);

/**
 * 프로젝트 멤버(ADR-0009 §3, P3-2). 공간의 운영 담당(OPERATOR)에게 이 프로젝트의 모든 행사(앞으로 만들 행사 포함)를 맡긴다.
 * 운영 권한과 사진 권한을 따로 고른다. 둘 다 비우고 저장하면 프로젝트에서 빠진다.
 */
export function StudioProjectMembers({ projectId, workspaceId }: { projectId: string; workspaceId: string }) {
  const { operators, saved, setSaved, draft, setDraft, error, load } = useOperatorGrants(
    workspaceId,
    useCallback(async () => {
      const current: Record<string, Grant> = {};
      for (const m of await listProjectMembers(projectId)) {
        current[m.userId] = { operations: m.operations, permissions: m.permissions };
      }
      return current;
    }, [projectId]),
    "프로젝트 멤버를 불러오지 못했어요.",
  );
  const { busy, notice, run } = useBusyRun();

  const apply = (userId: string, next: Grant | null) => {
    const set = (prev: Record<string, Grant>) => {
      const copy = { ...prev };
      if (next) copy[userId] = next;
      else delete copy[userId];
      return copy;
    };
    setSaved(set);
    setDraft(set);
  };

  const toggle = <K extends keyof Grant>(userId: string, key: K, item: Grant[K][number], on: boolean) =>
    setDraft((prev) => {
      const grant = prev[userId] ?? EMPTY;
      const list = grant[key] as string[];
      return {
        ...prev,
        [userId]: { ...grant, [key]: on ? [...list, item] : list.filter((v) => v !== item) },
      };
    });

  return (
    <OperatorGrantList
      error={error}
      onRetry={() => void load()}
      operators={operators}
      target="프로젝트"
      notice={
        notice ? (
          <p role="alert" className="text-[13px] text-(--hc-danger)">
            <Sentences text={notice} />
          </p>
        ) : null
      }
      footnote="프로젝트 권한은 이 프로젝트의 모든 행사에 같이 적용돼요. 행사마다 따로 준 권한은 행사 화면에서 관리해요."
    >
      {(operator) => {
        const value = draft[operator.userId] ?? EMPTY;
        const member = saved[operator.userId];
        const changed = !same(value, member ?? EMPTY);
        return (
          <li key={operator.userId} className="hc-surface-well flex flex-col gap-2 rounded-2xl p-3">
            <p className="text-[14px] font-semibold">
              {operator.name}
              {member ? <span className="ml-2 text-[12px] font-normal text-(--hc-muted)">멤버</span> : null}
            </p>
            <fieldset disabled={busy !== null} className="flex flex-col gap-1">
              <legend className="text-[12px] text-(--hc-muted)">운영 권한</legend>
              <GrantChecks
                items={EVENT_OPERATIONS}
                labels={OPERATION_LABEL}
                value={value.operations}
                onToggle={(op, on) => toggle(operator.userId, "operations", op, on)}
              />
            </fieldset>
            <fieldset disabled={busy !== null} className="flex flex-col gap-1">
              <legend className="text-[12px] text-(--hc-muted)">사진 권한</legend>
              <GrantChecks
                items={EVENT_PERMISSIONS}
                labels={PERMISSION_LABEL}
                value={value.permissions}
                onToggle={(perm, on) => toggle(operator.userId, "permissions", perm, on)}
              />
            </fieldset>
            <div className="flex flex-wrap gap-2">
              {changed ? (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() =>
                    void run(
                      operator.userId,
                      async () => {
                        const next = await putProjectMember(
                          projectId,
                          operator.userId,
                          EVENT_OPERATIONS.filter((op) => value.operations.includes(op)),
                          EVENT_PERMISSIONS.filter((perm) => value.permissions.includes(perm)),
                        );
                        // 둘 다 비면 서버가 멤버에서 뺀다(본문 없음).
                        apply(
                          operator.userId,
                          next && (next.operations.length || next.permissions.length)
                            ? { operations: next.operations, permissions: next.permissions }
                            : null,
                        );
                      },
                      "프로젝트 권한을 저장하지 못했어요.",
                    )
                  }
                  className="hc-button-primary h-11 rounded-full px-4 text-[13px] font-semibold disabled:opacity-50"
                >
                  {busy === operator.userId ? <Busy>저장 중</Busy> : "저장"}
                </button>
              ) : null}
              {member ? (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() =>
                    void run(
                      operator.userId,
                      async () => {
                        await removeProjectMember(projectId, operator.userId);
                        apply(operator.userId, null);
                      },
                      "프로젝트에서 빼지 못했어요.",
                    )
                  }
                  className="h-11 rounded-full px-3 text-[13px] text-(--hc-muted) disabled:opacity-50"
                >
                  프로젝트에서 빼기
                </button>
              ) : null}
            </div>
          </li>
        );
      }}
    </OperatorGrantList>
  );
}
