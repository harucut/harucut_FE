"use client";

import { clientApi } from "@/lib/clientApi";
import { apiData, apiList } from "@/lib/apiEnvelope";
import { DEFAULT_REQUEST_DEADLINE_MS, withRequestDeadline } from "@/lib/requestDeadline";

/**
 * 서버 초안(ADR-0006 §5). 다른 기기에서 이어 편집하려고 둔다 — 같은 기기의 새로고침 복구는
 * 여전히 localStorage 초안(`lib/themeEditorDraft.ts`)이 맡는다.
 *
 * 서버는 `document` 를 해석하지 않는다. 대신 `assetIds` 가 「이 초안이 아직 쓰는 자산」의
 * 근거라서, 빠뜨린 자산은 정리 배치가 지울 수 있다(`lib/serverEditorDocument.ts` 가 함께 만든다).
 */
export type FrameDraftSummary = {
  draftId: string;
  /** 새 프레임 초안이면 null. */
  frameId: number | null;
  /** 다음 저장에 그대로 보낼 값. */
  revision: number;
  updatedAt: string;
};

type FrameDraft = FrameDraftSummary & { document: unknown };

/** 다른 기기가 먼저 저장했다(409 DRAFT-001). `data` 에 서버의 지금 revision 이 실린다. */
export const DRAFT_CONFLICT_CODE = "DRAFT-001";
/** 초안 문서가 256KB 를 넘었다(413 DRAFT-002). */
export const DRAFT_TOO_LARGE_CODE = "DRAFT-002";

/** 자동 저장은 한 번에 하나만 돈다. 응답 없이 멈춘 요청 하나가 그 뒤의 저장을 모두 막지 않게 끊는다. */
function bounded<T>(request: (signal: AbortSignal) => Promise<T>): Promise<T> {
  return withRequestDeadline(DEFAULT_REQUEST_DEADLINE_MS, request);
}

/** 저장본 수정이면 그 프레임 id, 새 프레임이면 `new`. 목록은 최근 것이 앞이라고 가정하지 않는다. */
export async function listFrameDrafts(frameId: number | "new", workspaceId?: string | null): Promise<FrameDraftSummary[]> {
  // 공간을 주면 그 공간의 초안만 온다 — 공간의 새 프레임이 개인 새 프레임 초안을 복구하지 않게.
  const workspace = workspaceId ? `&workspaceId=${encodeURIComponent(workspaceId)}` : "";
  return bounded((signal) =>
    apiList<FrameDraftSummary>(clientApi.get(`/api/client/user/frame-drafts?frameId=${frameId}${workspace}`, { signal })),
  );
}

export async function getFrameDraft(draftId: string): Promise<FrameDraft> {
  return bounded((signal) =>
    apiData<FrameDraft>("초안", clientApi.get(`/api/client/user/frame-drafts/${encodeURIComponent(draftId)}`, { signal })),
  );
}

export async function createFrameDraft(body: {
  frameId?: number;
  /** 공간 프레임의 초안이면 그 공간. 없으면 개인 공간이다. */
  workspaceId?: string;
  document: unknown;
  assetIds: string[];
}): Promise<FrameDraft> {
  return bounded((signal) =>
    apiData<FrameDraft>("초안", clientApi.post("/api/client/user/frame-drafts", body, { signal })),
  );
}

export async function updateFrameDraft(
  draftId: string,
  body: { revision: number; document: unknown; assetIds: string[] },
): Promise<FrameDraft> {
  return bounded((signal) =>
    apiData<FrameDraft>("초안", clientApi.put(`/api/client/user/frame-drafts/${encodeURIComponent(draftId)}`, body, { signal })),
  );
}

export async function deleteFrameDraft(draftId: string): Promise<void> {
  await clientApi.delete(`/api/client/user/frame-drafts/${encodeURIComponent(draftId)}`);
}
