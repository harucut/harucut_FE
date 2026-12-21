import type { ApiEnvelope } from "@/lib/api-types";
import { apiData, apiList, requireData } from "@/lib/apiEnvelope";
import { clientApi } from "@/lib/clientApi";
import type { EventOperation, EventPermission } from "@/lib/studio/accessApi";
import type { EventSettings } from "@/lib/studio/studioApi";

/**
 * 프로젝트와 브랜드 기본값 상속(ADR-0009 §2, 백엔드 P3-1).
 *
 * 유효 설정 = 공간 기본값 ⊕ 프로젝트 기본값 ⊕ 행사 설정(경로 단위로 뒤가 이김). 게시할 때 발행본에 굳힌다 —
 * 상위 기본값을 바꿔도 운영 중 행사는 다시 게시하기 전까지 그대로다. 프로젝트는 선택이다.
 */

/** 상속 가능한 행사 설정. 공간·프로젝트 기본값과 행사의 직접 값이 같은 모양이다. 목록은 통째로 대체된다. */
export type BrandDefaults = Pick<
  EventSettings,
  | "timezone"
  | "byodEnabled"
  | "boothEnabled"
  | "resultRetentionDays"
  | "allowedLayouts"
  | "frames"
  | "consentItems"
  | "theme"
  | "freeText"
>;

export type Project = {
  projectId: string;
  workspaceId: string;
  name: string;
  archived: boolean;
  brandDefaults?: BrandDefaults | null;
  createdAt: string;
};

export type SettingSource = "WORKSPACE" | "PROJECT" | "EVENT";

/** sources 는 값이 있는 경로(테마는 `theme.colors.bg` 처럼 하위 키까지)마다 출처. 키가 없으면 어디에도 값이 없다. */
type EffectiveSettings = { settings: EventSettings; sources: Record<string, SettingSource> };

export async function listProjects(workspaceId: string): Promise<Project[]> {
  return apiList<Project>(clientApi.get(
    `/api/client/workspaces/${encodeURIComponent(workspaceId)}/projects`,
  ));
}

/** brandDefaults 가 없으면 JSON 에서 빠진다(undefined). */
export async function createProject(workspaceId: string, name: string, brandDefaults?: BrandDefaults): Promise<Project> {
  return apiData<Project>("프로젝트", clientApi.post(
    `/api/client/workspaces/${encodeURIComponent(workspaceId)}/projects`,
    { name, brandDefaults },
  ));
}

/** 보낸 것만 바뀐다. brandDefaults 는 키마다 머지 패치(null 이면 그 키를 지운다). */
export async function updateProject(
  projectId: string,
  patch: { name?: string; archived?: boolean; brandDefaults?: Partial<Record<keyof BrandDefaults, unknown>> },
): Promise<Project> {
  return apiData<Project>("프로젝트", clientApi.patch(`/api/client/projects/${encodeURIComponent(projectId)}`, patch));
}

export async function getWorkspaceBrandDefaults(workspaceId: string): Promise<BrandDefaults> {
  const res = await clientApi.get<ApiEnvelope<{ workspaceId: string; brandDefaults?: BrandDefaults | null }>>(
    `/api/client/workspaces/${encodeURIComponent(workspaceId)}/brand-defaults`,
  );
  return requireData(res.data, "공간 기본값").brandDefaults ?? {};
}

/** 본문이 곧 머지 패치 — 보낸 키만 바뀌고 null 이면 그 키를 지운다. */
export async function updateWorkspaceBrandDefaults(
  workspaceId: string,
  patch: Partial<Record<keyof BrandDefaults, unknown>>,
): Promise<BrandDefaults> {
  const res = await clientApi.patch<ApiEnvelope<{ workspaceId: string; brandDefaults?: BrandDefaults | null }>>(
    `/api/client/workspaces/${encodeURIComponent(workspaceId)}/brand-defaults`,
    patch,
  );
  return requireData(res.data, "공간 기본값").brandDefaults ?? {};
}

export async function getEffectiveSettings(eventId: string): Promise<EffectiveSettings> {
  const res = await clientApi.get<ApiEnvelope<EffectiveSettings>>(
    `/api/client/events/${encodeURIComponent(eventId)}/effective-settings`,
  );
  const data = requireData(res.data, "유효 설정");
  return { settings: data.settings ?? {}, sources: data.sources ?? {} };
}

/** 프로젝트 멤버(P3-2) — 그 프로젝트의 모든 행사(앞으로 만들 행사 포함)에 같은 권한. 대상은 공간의 OPERATOR 멤버. */
type ProjectMember = {
  userId: string;
  name: string;
  operations: EventOperation[];
  permissions: EventPermission[];
  createdAt: string;
};

export async function listProjectMembers(projectId: string): Promise<ProjectMember[]> {
  return apiList<ProjectMember>(clientApi.get(`/api/client/projects/${encodeURIComponent(projectId)}/members`));
}

/** 통째로 바꾸고(없으면 만든다), 둘 다 비면 뺀다. */
export async function putProjectMember(
  projectId: string,
  userId: string,
  operations: EventOperation[],
  permissions: EventPermission[],
): Promise<ProjectMember | null> {
  const res = await clientApi.put<ApiEnvelope<ProjectMember>>(
    `/api/client/projects/${encodeURIComponent(projectId)}/members/${encodeURIComponent(userId)}`,
    { operations, permissions },
  );
  return res.data.data ?? null;
}

export async function removeProjectMember(projectId: string, userId: string): Promise<void> {
  await clientApi.delete(`/api/client/projects/${encodeURIComponent(projectId)}/members/${encodeURIComponent(userId)}`);
}
