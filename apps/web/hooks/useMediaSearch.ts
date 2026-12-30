"use client";

import { useCallback } from "react";
import type { UserMedia } from "@/lib/api-types";
import { usePagedMedia } from "@/hooks/usePagedMedia";

type MediaSearchQuery = {
  title: string;
  startDate: string;
  endDate: string;
};

/** 조건이 하나라도 있는가. 없으면 검색하지 않는다(그리드가 그대로 보인다). */
function hasSearchCondition(query: MediaSearchQuery) {
  return Boolean(query.title.trim() || query.startDate || query.endDate);
}

/** 시작일이 종료일보다 늦은가. 서버에 보내기 전에 막는다(BE 는 400 GEN-002). */
export function isReversedRange(query: MediaSearchQuery) {
  return Boolean(query.startDate && query.endDate && query.startDate > query.endDate);
}

/** 기록 검색(BE #91 title·startDate·endDate). 그리드 목록과 따로 받는다 — 섞으면 그리드의 다음 페이지 자리가 어긋난다. */
export function useMediaSearch(query: MediaSearchQuery, reconcile: (list: UserMedia[]) => UserMedia[]) {
  const enabled = hasSearchCondition(query) && !isReversedRange(query);
  const { title } = query;
  const paged = usePagedMedia(reconcile, { enabled, condition: query });

  /** 이 이름이 지금 검색어에 걸리는가(서버와 같은 규칙: 부분 일치, 대소문자 무시). 검색어가 없으면 늘 걸린다. */
  const matchesTitle = useCallback(
    (name: string) => !title.trim() || name.toLowerCase().includes(title.trim().toLowerCase()),
    [title],
  );

  return { ...paged, enabled, matchesTitle };
}
