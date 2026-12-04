"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { UserMedia } from "@/lib/api-types";
import { listMyMediaPage } from "@/lib/userMediaApi";
import { serverDateTimeToMillis } from "@harucut/shared";

/** 겹친 것은 한 번만 두고 서버와 같은 순서(최신 먼저, 같으면 번호 큰 것 먼저)로 다시 세운다. */
function mergeResults(current: UserMedia[], incoming: UserMedia[]) {
  const seen = new Set(current.map((item) => item.mediaId));
  return [...current, ...incoming.filter((item) => !seen.has(item.mediaId))].sort(
    (a, b) => serverDateTimeToMillis(b.createdAt) - serverDateTimeToMillis(a.createdAt) || b.mediaId - a.mediaId,
  );
}

export type MediaSearchQuery = {
  title: string;
  startDate: string;
  endDate: string;
};

const SEARCH_PAGE_SIZE = 30;

/** 조건이 하나라도 있는가. 없으면 검색하지 않는다(그리드가 그대로 보인다). */
export function hasSearchCondition(query: MediaSearchQuery) {
  return Boolean(query.title.trim() || query.startDate || query.endDate);
}

/** 시작일이 종료일보다 늦은가. 서버에 보내기 전에 막는다(BE 는 400 GEN-002). */
export function isReversedRange(query: MediaSearchQuery) {
  return Boolean(query.startDate && query.endDate && query.startDate > query.endDate);
}

/**
 * 기록 검색(BE #91 title·startDate·endDate). 그리드 목록과 따로 받는다 — 섞으면 그리드의 다음 페이지 자리가 어긋난다.
 *
 * - 조건이 바뀌면 처음(page 0)부터 다시 받는다. 늦게 온 옛 조건의 응답은 버린다(요청 번호).
 * - 지우기·이름 바꾸기는 `update` 로 같이 고친다. 늦게 온 응답에도 `reconcile` 로 반영한다(그리드와 같은 규칙).
 * - 다음 페이지는 서버가 준 장수만큼 나아간다. 검색 중에 지우면 그만큼 당긴다 — 한 장을 건너뛰느니 겹쳐 받는다.
 */
export function useMediaSearch(query: MediaSearchQuery, reconcile: (list: UserMedia[]) => UserMedia[]) {
  const enabled = hasSearchCondition(query) && !isReversedRange(query);
  const { title, startDate, endDate } = query;

  const [items, setItems] = useState<UserMedia[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const requestRef = useRef(0);
  const loadingMoreRef = useRef(false);
  /*
    결과를 바꾸는 일(지우기·검색어에서 빠지는 이름 바꾸기)을 시작한 수와 끝난 수. 다음 페이지를 받는 동안 진행 중이던
    것까지 세어 그만큼 앞에서 다시 받는다 — 서버가 먼저 반영하고 응답 순서가 뒤집혀도 경계의 한 장을 빠뜨리지 않게
    (그리드와 같은 규칙, app/history/page.tsx #653).
  */
  const changeStartedRef = useRef(0);
  const changeSettledRef = useRef(0);

  useEffect(() => {
    const request = ++requestRef.current;
    loadingMoreRef.current = false;
    void (async () => {
      // 이펙트 안에서 곧바로 setState 하지 않도록 한 틈 넘긴다(react-hooks/set-state-in-effect).
      await Promise.resolve();
      if (request !== requestRef.current) return;
      setItems([]);
      setTotal(0);
      setOffset(0);
      setError(false);
      setMoreError(false);
      setLoadingMore(false);
      changeStartedRef.current = 0;
      changeSettledRef.current = 0;
      if (!enabled) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const page = await listMyMediaPage(0, SEARCH_PAGE_SIZE, { title, startDate, endDate });
        if (request !== requestRef.current) return;
        setItems(reconcile(page.items));
        setTotal(page.total);
        setOffset(page.items.length);
      } catch (searchError) {
        console.error(searchError);
        if (request === requestRef.current) setError(true);
      } finally {
        if (request === requestRef.current) setLoading(false);
      }
    })();
  }, [enabled, title, startDate, endDate, reconcile, retryKey]);

  const hasMore = enabled && !loading && !error && offset < total;

  const loadMore = useCallback(async () => {
    if (loadingMoreRef.current || !hasMore) return;
    const request = requestRef.current;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setMoreError(false);
    const pageIndex = Math.floor(offset / SEARCH_PAGE_SIZE);
    const settledBefore = changeSettledRef.current;
    try {
      const page = await listMyMediaPage(pageIndex, SEARCH_PAGE_SIZE, { title, startDate, endDate });
      if (request !== requestRef.current) return;
      const incoming = reconcile(page.items);
      // 경계를 되찾으려 앞에서 다시 받은 장은 끝이 아니라 제자리에 들어가야 한다(Codex CLI 리뷰 #657).
      setItems((current) => mergeResults(current, incoming));
      const deletedMeanwhile = changeStartedRef.current - settledBefore;
      const next =
        deletedMeanwhile > 0
          ? Math.max(0, pageIndex * SEARCH_PAGE_SIZE - deletedMeanwhile)
          : pageIndex * SEARCH_PAGE_SIZE + page.items.length;
      setOffset(next);
      // 빈 페이지면 끝이다 — 단 그 사이 지웠으면 빈 것은 앞으로 당겨진 탓일 수 있으니 서버 장수를 믿고 앞에서 다시 받는다.
      setTotal(page.items.length === 0 && deletedMeanwhile <= 0 ? next : page.total);
    } catch (searchError) {
      console.error(searchError);
      if (request === requestRef.current) setMoreError(true);
    } finally {
      if (request === requestRef.current) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    }
  }, [hasMore, offset, title, startDate, endDate, reconcile]);

  /**
   * 지우기·이름 바꾸기를 검색 결과에도 건다. `leftServer` 면 그 사진이 서버의 검색 결과에서 빠졌다는 뜻이라
   * 다음 자리와 전체 장수를 하나 당긴다(지웠거나, 검색어와 맞지 않는 이름으로 바꿨다).
   */
  const update = useCallback((change: (list: UserMedia[]) => UserMedia[], leftServer = false) => {
    setItems(change);
    if (leftServer) {
      setTotal((current) => Math.max(0, current - 1));
      setOffset((current) => Math.max(0, current - 1));
    }
  }, []);
  /** 결과를 바꿀 수 있는 요청(지우기·이름 바꾸기)을 시작할 때와 끝날 때(성공·실패 무관) 부른다. */
  const beginChange = useCallback(() => {
    changeStartedRef.current += 1;
  }, []);
  const settleChange = useCallback(() => {
    changeSettledRef.current += 1;
  }, []);
  /** 이 이름이 지금 검색어에 걸리는가(서버와 같은 규칙: 부분 일치, 대소문자 무시). 검색어가 없으면 늘 걸린다. */
  const matchesTitle = useCallback(
    (name: string) => !title.trim() || name.toLowerCase().includes(title.trim().toLowerCase()),
    [title],
  );

  const retry = useCallback(() => setRetryKey((current) => current + 1), []);
  const retryMore = useCallback(() => {
    setMoreError(false);
    void loadMore();
  }, [loadMore]);

  return {
    enabled,
    items,
    total,
    loading,
    error,
    loadingMore,
    moreError,
    hasMore,
    loadMore,
    retry,
    retryMore,
    update,
    beginChange,
    settleChange,
    matchesTitle,
  };
}
