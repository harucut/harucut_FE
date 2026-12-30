"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { serverDateTimeToMillis } from "@harucut/shared";
import type { UserMedia } from "@/lib/api-types";
import { listMyMediaPage } from "@/lib/userMediaApi";

/** 한 번에 받는 기록 장수. 폰 두 줄 그리드로 대여섯 화면 — 첫 화면은 빨리, 내리는 동안 다음이 온다. */
export const MEDIA_PAGE_SIZE = 30;

/** 겹친 것은 한 번만 두고 서버와 같은 순서(최신 먼저, 같으면 번호 큰 것 먼저)로 다시 세운다. */
export function mergeMedia(current: UserMedia[], incoming: UserMedia[]) {
  const seen = new Set(current.map((item) => item.mediaId));
  return [...current, ...incoming.filter((item) => !seen.has(item.mediaId))].sort(
    (a, b) => serverDateTimeToMillis(b.createdAt) - serverDateTimeToMillis(a.createdAt) || b.mediaId - a.mediaId,
  );
}

/** 검색 조건. 안 주면 모든 기록이다. */
type MediaCondition = { title?: string; startDate?: string; endDate?: string };

/**
 * 기록을 나눠 받는다. 기록 그리드와 검색 결과가 같이 쓴다.
 *
 * - 조건이 바뀌면 처음(page 0)부터 다시 받는다. 늦게 온 옛 조건의 응답은 버린다(요청 번호).
 * - 다음 페이지 번호는 받은 장수가 아니라 **서버 목록에서 읽은 자리**(offset)로 정한다. 그 사이 다른 기기에서 새 사진이
 *   생기면 겹쳐 받은 것이 걸러져, 장수로 정하면 같은 페이지만 되풀이하다 멈췄다(Codex CLI 리뷰 #650).
 * - 지우기·이름 바꾸기는 `update` 로 고친다. 받는 동안의 변경은 늦게 온 응답에도 `reconcile` 로 반영한다.
 */
export function usePagedMedia(
  reconcile: (list: UserMedia[]) => UserMedia[],
  { enabled = true, condition }: { enabled?: boolean; condition?: MediaCondition } = {},
) {
  const conditional = condition !== undefined;
  const { title = "", startDate = "", endDate = "" } = condition ?? {};

  const [items, setItems] = useState<UserMedia[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(enabled);
  /** 첫 페이지를 못 받은 이유. 문구는 화면이 고른다. */
  const [error, setError] = useState<unknown>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const requestRef = useRef(0);
  const loadingMoreRef = useRef(false);
  /*
    목록을 바꾸는 일(지우기·검색어에서 빠지는 이름 바꾸기)을 시작한 수와 끝난 수. 다음 페이지를 받는 동안 진행 중이던 것까지
    세어 그만큼 앞에서 다시 받는다 — 한 장을 건너뛰느니 한 장을 겹쳐 받는다. 끝난 뒤가 아니라 **시작할 때** 센다: 서버가
    먼저 반영하고 다음 페이지 응답이 그 응답보다 먼저 오면, 끝난 뒤에 세는 방식은 그 변경을 놓친다(#651, #653).
  */
  const changeStartedRef = useRef(0);
  const changeSettledRef = useRef(0);

  const fetchPage = useCallback(
    (page: number) =>
      conditional
        ? listMyMediaPage(page, MEDIA_PAGE_SIZE, { title, startDate, endDate })
        : listMyMediaPage(page, MEDIA_PAGE_SIZE),
    [conditional, title, startDate, endDate],
  );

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
      setError(null);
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
        const page = await fetchPage(0);
        if (request !== requestRef.current) return;
        setItems(mergeMedia([], reconcile(page.items)));
        setTotal(page.total);
        setOffset(page.items.length);
      } catch (loadError) {
        console.error(loadError);
        if (request === requestRef.current) setError(loadError ?? new Error("기록을 받지 못했다"));
      } finally {
        if (request === requestRef.current) setLoading(false);
      }
    })();
    // 떠난 화면·옛 조건의 응답은 버린다.
    return () => {
      requestRef.current += 1;
    };
  }, [enabled, fetchPage, reconcile, retryKey]);

  const hasMore = enabled && !loading && error === null && offset < total;

  const loadMore = useCallback(async () => {
    if (loadingMoreRef.current || !hasMore) return;
    const request = requestRef.current;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setMoreError(false);
    const pageIndex = Math.floor(offset / MEDIA_PAGE_SIZE);
    const settledBefore = changeSettledRef.current;
    try {
      const page = await fetchPage(pageIndex);
      if (request !== requestRef.current) return;
      const changedMeanwhile = changeStartedRef.current - settledBefore;
      const incoming = reconcile(page.items);
      // 지금 목록에 붙인다(요청 전 목록이 아니라). 경계를 되찾으려 앞에서 다시 받은 장은 제자리에 들어간다(Codex CLI 리뷰 #657).
      setItems((current) => mergeMedia(current, incoming));
      const next =
        changedMeanwhile > 0
          ? Math.max(0, pageIndex * MEDIA_PAGE_SIZE - changedMeanwhile)
          : pageIndex * MEDIA_PAGE_SIZE + page.items.length;
      setOffset(next);
      // 빈 페이지면 끝이다 — 서버 전체 장수가 어긋나 있어도 같은 자리를 끝없이 부르지 않게. 단 그 사이 지웠으면 빈 것은
      // 앞으로 당겨진 탓일 수 있으니 서버 장수를 믿고 앞에서 다시 받는다(Codex CLI 리뷰 #657).
      setTotal(page.items.length === 0 && changedMeanwhile <= 0 ? next : page.total);
    } catch (loadError) {
      console.error(loadError);
      if (request === requestRef.current) setMoreError(true);
    } finally {
      if (request === requestRef.current) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    }
  }, [hasMore, offset, fetchPage, reconcile]);

  /** 받은 목록을 고친다. `leftServer` 면 그 사진이 서버 목록에서도 빠졌다는 뜻이라 다음 자리와 전체 장수를 하나 당긴다. */
  const update = useCallback((change: (list: UserMedia[]) => UserMedia[], leftServer = false) => {
    setItems(change);
    if (leftServer) {
      setTotal((current) => Math.max(0, current - 1));
      setOffset((current) => Math.max(0, current - 1));
    }
  }, []);
  /** 목록을 바꿀 수 있는 요청(지우기·이름 바꾸기)을 시작할 때와 끝날 때(성공·실패 무관) 부른다. */
  const beginChange = useCallback(() => {
    changeStartedRef.current += 1;
  }, []);
  const settleChange = useCallback(() => {
    changeSettledRef.current += 1;
  }, []);
  const retry = useCallback(() => setRetryKey((current) => current + 1), []);

  return {
    items,
    total,
    loading,
    error,
    loadingMore,
    moreError,
    hasMore,
    loadMore,
    retry,
    update,
    beginChange,
    settleChange,
  };
}
