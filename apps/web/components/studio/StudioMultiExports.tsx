"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ExportList, ExportLoadError, openWithoutReferrer, useExportList } from "@/components/studio/exportShared";
import { eventDateCopy, sortEvents } from "@/components/studio/studioFormat";
import { KindNotice, type KindNoticeValue } from "@/components/studio/studioShared";
import { getApiErrorDetails, getUserFacingApiErrorMessage } from "@/lib/apiError";
import {
  MAX_EXPORT_EVENTS,
  MAX_EXPORT_PHOTOS,
  blockedExportEventIds,
  createMultiExport,
  getMultiExportDownload,
  listMultiExports,
  type MultiExportScope,
  type MultiPhotoExport,
} from "@/lib/studio/photosApi";
import { listProjects, type Project } from "@/lib/studio/projectsApi";
import type { StudioEvent } from "@/lib/studio/studioApi";
import { Sentences } from "@/components/ui/Sentences";
import { Busy } from "@/components/ui/Busy";

/** 범위 키 — 「공간 전체」는 빈 문자열, 프로젝트는 그 id. */
function scopeOf(workspaceId: string, key: string): MultiExportScope {
  return key ? { kind: "project", projectId: key } : { kind: "workspace", workspaceId };
}

/**
 * 여러 행사 사진 묶기(ADR-0009 §6, P3-5). 프로젝트나 공간 범위에서 행사를 골라 보이는 완성 사진 전부를 한 ZIP 으로 묶는다.
 * 흐름은 행사 묶음과 같다 — 만들기 → 상태를 다시 물음 → 받기. 권한 없는 행사는 서버가 조용히 빼지 않고 막으므로, 그 행사를 이름으로 알린다.
 */
export function StudioMultiExports({
  workspaceId,
  canUseWorkspace,
  events,
}: {
  workspaceId: string;
  /** 공간 범위는 OWNER·ADMIN 만. 운영 담당은 멤버인 프로젝트 범위만 쓴다. */
  canUseWorkspace: boolean;
  /** 이 공간에서 내가 보는 행사(운영 담당은 맡은 행사만). */
  events: StudioEvent[];
}) {
  const [projects, setProjects] = useState<Project[] | null>(null);
  // 프로젝트 목록을 못 받은 것과 맡은 프로젝트가 없는 것은 다르다(Codex #558) — 못 받았으면 다시 받을 수 있게 둔다.
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [projectsAttempt, setProjectsAttempt] = useState(0);
  const [scopeKey, setScopeKey] = useState<string | null>(canUseWorkspace ? "" : null);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<KindNoticeValue | null>(null);

  useEffect(() => {
    let cancelled = false;
    listProjects(workspaceId)
      .then((list) => {
        if (cancelled) return;
        setProjects(list);
        setProjectsError(null);
        // 공간 범위를 못 쓰면 첫 프로젝트로 시작한다.
        if (!canUseWorkspace) setScopeKey((prev) => prev ?? list[0]?.projectId ?? null);
      })
      .catch((cause) => {
        if (cancelled) return;
        setProjectsError(getUserFacingApiErrorMessage(cause, "프로젝트 목록을 불러오지 못했어요."));
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId, canUseWorkspace, projectsAttempt]);

  // 사용자가 마지막으로 고른 범위. 만들기 응답이 왔을 때 요청을 보낸 범위와 다르면 그 응답은 버린다(Codex #558).
  const scopeRef = useRef(scopeKey);

  const { exports, loadError, load, prepend, reset } = useExportList(
    useMemo(
      () => (scopeKey === null ? null : () => listMultiExports(scopeOf(workspaceId, scopeKey))),
      [workspaceId, scopeKey],
    ),
  );

  const projectsRetry = projectsError ? (
    <ExportLoadError
      message={projectsError}
      label="다시 불러오기"
      onRetry={() => {
        setProjectsError(null);
        setProjectsAttempt((n) => n + 1);
      }}
    />
  ) : null;

  if (scopeKey === null) {
    // 운영 담당은 프로젝트 범위만 쓴다. 목록을 못 받았으면 다시 받게 하고, 받았는데 없으면 그렇다고 알린다.
    if (projectsError) return projectsRetry;
    return projects === null ? null : (
      <p className="text-[13px] text-(--hc-muted)">맡은 프로젝트가 있어야 여러 행사 사진을 한 번에 묶을 수 있어요.</p>
    );
  }

  // 공간을 바꾼 직후엔 부모가 아직 앞 공간의 행사 목록을 들고 있다 — 이 공간의 행사만 고르게 한다(Codex #558).
  const ownEvents = sortEvents(events.filter((e) => e.workspaceId === workspaceId));
  const candidates = scopeKey ? ownEvents.filter((e) => e.settings.projectId === scopeKey) : ownEvents;
  const nameOf = (eventId: string) =>
    ownEvents.find((e) => e.eventId === eventId)?.settings.name || eventId;

  const changeScope = (key: string) => {
    reset();
    scopeRef.current = key;
    setScopeKey(key);
    setPicked([]);
    setNotice(null);
  };

  const create = async () => {
    const requested = scopeKey;
    const eventIds = candidates.map((e) => e.eventId).filter((id) => picked.includes(id));
    if (eventIds.length === 0) return;
    setBusy("create");
    setNotice(null);
    try {
      const created = await createMultiExport(scopeOf(workspaceId, requested), eventIds);
      if (scopeRef.current !== null && scopeRef.current !== requested) return;
      prepend(created);
      setPicked([]);
      setNotice({ kind: "ok", text: `${created.photoCount}장을 묶고 있어요. 다 되면 아래에서 받을 수 있어요.` });
    } catch (cause) {
      const base = getUserFacingApiErrorMessage(cause, "묶음을 만들지 못했어요.");
      const blocked = blockedExportEventIds(cause);
      setNotice({ kind: "error", text: blocked.length ? `${base} (${blocked.map(nameOf).join(", ")})` : base });
    } finally {
      setBusy(null);
    }
  };

  const download = async (item: MultiPhotoExport) => {
    setBusy(item.exportId);
    setNotice(null);
    try {
      const { url } = await getMultiExportDownload(scopeOf(workspaceId, scopeKey), item.exportId);
      openWithoutReferrer(url);
    } catch (cause) {
      const base = getUserFacingApiErrorMessage(cause, "묶음을 받지 못했어요.");
      const blocked = blockedExportEventIds(cause);
      setNotice({ kind: "error", text: blocked.length ? `${base} (${blocked.map(nameOf).join(", ")})` : base });
      if (getApiErrorDetails(cause).code === "EXPORT-002") void load();
    } finally {
      setBusy(null);
    }
  };

  const allPicked = candidates.length > 0 && candidates.every((e) => picked.includes(e.eventId));
  // 보이는 후보 안에서 고른 것만 센다 — 목록이 바뀌어 사라진 선택이 버튼을 살리지 않게.
  const pickedCount = candidates.filter((e) => picked.includes(e.eventId)).length;
  const tooManyEvents = pickedCount > MAX_EXPORT_EVENTS;

  return (
    <div className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-[13px] font-semibold">
        범위
        <select
          value={scopeKey}
          // 만들기·받기 중에는 범위를 바꾸지 않는다 — 앞 범위의 응답이 새 범위 목록에 섞이지 않게.
          disabled={busy !== null}
          onChange={(e) => changeScope(e.target.value)}
          className="hc-input h-11 rounded-xl border px-2 text-[14px] font-normal"
        >
          {canUseWorkspace ? <option value="">공간 전체</option> : null}
          {(projects ?? []).map((p) => (
            <option key={p.projectId} value={p.projectId}>
              {p.name}
            </option>
          ))}
        </select>
      </label>

      {projectsRetry}

      {candidates.length === 0 ? (
        <p className="text-[13px] text-(--hc-muted)">이 범위에 고를 행사가 없어요.</p>
      ) : (
        <fieldset className="flex flex-col gap-1" disabled={busy !== null}>
          <legend className="mb-1 text-[13px] font-semibold">담을 행사</legend>
          <label className="flex min-h-11 items-center gap-2 text-[14px]">
            <input
              type="checkbox"
              className="size-5"
              checked={allPicked}
              onChange={(e) => setPicked(e.target.checked ? candidates.map((ev) => ev.eventId) : [])}
            />
            모두 고르기
          </label>
          {candidates.map((event) => (
            <label key={event.eventId} className="flex min-h-11 items-center gap-2 text-[14px]">
              <input
                type="checkbox"
                className="size-5"
                checked={picked.includes(event.eventId)}
                onChange={(e) =>
                  setPicked((prev) =>
                    e.target.checked ? [...prev, event.eventId] : prev.filter((id) => id !== event.eventId),
                  )
                }
              />
              <span className="min-w-0 break-words">
                {event.settings.name || "이름 없는 행사"}
                <span className="ml-2 text-[12px] text-(--hc-muted)">{eventDateCopy(event)}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}

      <button
        type="button"
        disabled={busy !== null || pickedCount === 0 || tooManyEvents}
        onClick={() => void create()}
        className="hc-button-secondary h-11 self-start rounded-full px-4 text-[13px] font-semibold disabled:opacity-50"
      >
        {busy === "create" ? <Busy>만드는 중</Busy> : `고른 행사 사진 묶기 (${pickedCount})`}
      </button>
      <p className="text-[12px] text-(--hc-muted)">
        <Sentences text={`고른 행사마다 보이는 완성 사진을 모두 담아요. 합쳐서 ${MAX_EXPORT_PHOTOS.toLocaleString("ko-KR")}장까지, 행사마다 폴더로 나뉘고, 다 된 묶음은 24시간 동안 받을 수 있어요. 사진 묶음 권한이 있는 행사만 담을 수 있어요.`} />
      </p>

      {tooManyEvents ? (
        <p role="alert" className="text-[13px] text-(--hc-danger)">
          한 번에 행사 {MAX_EXPORT_EVENTS}개까지 담을 수 있어요.
        </p>
      ) : null}
      {notice ? <KindNotice notice={notice} /> : null}
      {loadError ? <ExportLoadError message={loadError} label="목록 다시 불러오기" onRetry={() => void load()} /> : null}

      <ExportList
        exports={exports}
        busy={busy}
        onDownload={(item) => void download(item)}
        summaryClassName="min-w-0"
        detail={(item) =>
          item.events?.length ? (
            <span className="block truncate text-[12px] text-(--hc-muted)">
              {item.events.map((e) => `${e.name} ${e.photoCount}장`).join(" · ")}
            </span>
          ) : null
        }
      />
    </div>
  );
}
