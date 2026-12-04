"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { UserMedia } from "@/lib/api-types";
import { listMyMediaPage } from "@/lib/userMediaApi";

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
  const deletedRef = useRef(0);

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
      deletedRef.current = 0;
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
    const deletedBefore = deletedRef.current;
    try {
      const page = await listMyMediaPage(pageIndex, SEARCH_PAGE_SIZE, { title, startDate, endDate });
      if (request !== requestRef.current) return;
      const incoming = reconcile(page.items);
      setItems((current) => {
        const seen = new Set(current.map((item) => item.mediaId));
        return [...current, ...incoming.filter((item) => !seen.has(item.mediaId))];
      });
      const deletedMeanwhile = deletedRef.current - deletedBefore;
      const next =
        deletedMeanwhile > 0
          ? Math.max(0, pageIndex * SEARCH_PAGE_SIZE - deletedMeanwhile)
          : pageIndex * SEARCH_PAGE_SIZE + page.items.length;
      setOffset(next);
      setTotal(page.items.length === 0 ? next : page.total);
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

  /** 지우기·이름 바꾸기를 검색 결과에도 건다. `removed` 면 다음 자리와 전체 장수를 하나 당긴다. */
  const update = useCallback((change: (list: UserMedia[]) => UserMedia[], removed = false) => {
    setItems(change);
    if (removed) {
      deletedRef.current += 1;
      setTotal((current) => Math.max(0, current - 1));
      setOffset((current) => Math.max(0, current - 1));
    }
  }, []);

  const retry = useCallback(() => setRetryKey((current) => current + 1), []);
  const retryMore = useCallback(() => {
    setMoreError(false);
    void loadMore();
  }, [loadMore]);

  return { enabled, items, total, loading, error, loadingMore, moreError, hasMore, loadMore, retry, retryMore, update };
}
