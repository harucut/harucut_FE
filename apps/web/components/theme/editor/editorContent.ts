import { resolveThemeAssetUrls } from "@/lib/frameAssets";
import { getImageUrlByKey } from "@/lib/presignedUploadApi";
import type { EditorDraft } from "@/lib/themeEditorDraft";
import { useThemeEditorStore } from "@/lib/themeEditorStore";
import type { ThemeExportJson } from "@/lib/types/themeEditor";

type EditorState = ReturnType<typeof useThemeEditorStore.getState>;

/**
 * 「편집기 내용」 — 사용자가 만든 것 전부다. 이탈 경고 지문, 이 기기의 초안, 서버 초안이 모두 이 여섯 값을 본다.
 * 값을 더하면 여기 한 곳에 더한다 — 쓰는 곳이 따로 적으면 하나씩 빠진다(`cells` 가 그렇게 네 곳에 따로 들어왔다).
 */
export type EditorContent = Pick<
  EditorState,
  "backgroundColor" | "background" | "cellCutouts" | "cells" | "components"
> & { frameId: NonNullable<EditorState["frameId"]> };

/** 스토어에서 편집기 내용을 꺼낸다. 판형이 아직 없으면(편집기가 자리잡기 전) null. */
export function selectEditorContent(s: EditorState): EditorContent | null {
  if (!s.frameId) return null;
  return {
    frameId: s.frameId,
    backgroundColor: s.backgroundColor,
    background: s.background,
    cellCutouts: s.cellCutouts,
    cells: s.cells,
    components: s.components,
  };
}

/**
 * 이번 세션에 사용자가 고친 것이 있다. 저장본 불러오기와 초안 들이기(hydrateDraft)는 되돌리기 이력을 비우고 편집만
 * 이력을 쌓는다 — 그래서 이 기기 임시본을 되살린 것은 편집으로 치지 않는다(내용을 견주면 그것까지 편집으로 본다).
 */
export function hasUserEdits() {
  return useThemeEditorStore.getState().past.length > 0;
}

/**
 * 초안(이 기기의 복구본·서버 문서)을 편집기에 들인다. key 로 된 이미지는 그릴 주소를 먼저 붙인다(저장본을 열 때와 같다).
 * 주소를 받는 사이 편집이 들어왔거나 편집기를 나갔으면(canApply 가 false) 들이지 않고 false 를 돌려준다 — 들이면 방금 한
 * 편집과 되돌리기 이력까지 덮는다(Codex 리뷰 #604).
 *
 * `keepBackgroundUrlOnMiss`: 배경 주소를 새로 받지 못했을 때 초안에 있던 주소를 그대로 쓴다(이 기기의 복구본).
 * 서버 문서는 쓰지 않는다 — 다른 기기가 적어 둔 주소다.
 */
export async function hydrateEditorFromSnapshot(
  snapshot: EditorDraft,
  canApply: () => boolean,
  options: { keepBackgroundUrlOnMiss: boolean },
): Promise<boolean> {
  const resolved = await resolveThemeAssetUrls({
    frameId: snapshot.frameId,
    components: snapshot.components as ThemeExportJson["components"],
  });
  const background =
    snapshot.background.type === "IMAGE" && snapshot.background.key
      ? {
          ...snapshot.background,
          url:
            (await getImageUrlByKey(snapshot.background.key)) ??
            (options.keepBackgroundUrlOnMiss ? snapshot.background.url : undefined),
        }
      : snapshot.background;
  if (!canApply()) return false;
  useThemeEditorStore
    .getState()
    .hydrateDraft(
      { ...snapshot, background, components: resolved.components as EditorDraft["components"] },
      { preserveHidden: true },
    );
  return true;
}
