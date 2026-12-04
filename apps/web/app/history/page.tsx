"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  Search,
  X,
} from "lucide-react";
import { parseServerDateTime, serverDateTimeToMillis } from "@harucut/shared";
import { getImageUrlByKey } from "@/lib/presignedUploadApi";
import {
  getApiErrorDetails,
  getUserFacingApiErrorMessage,
} from "@/lib/apiError";
import {
  HistoryNotice,
  HistoryPhotoViewer,
  type HistoryNoticeValue,
} from "@/components/history/HistoryPhotoViewer";
import { AppNav } from "@/components/layout/AppNav";
import { MobileTabBar } from "@/components/layout/MobileTabBar";
import { RecordSourceDialog } from "@/components/shoot/RecordSourceDialog";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { SingleFieldDialog } from "@/components/ui/SingleFieldDialog";
import { downloadFromUrl } from "@/lib/canvas/composeFrame";
import { getNativeSaveErrorMessage } from "@/lib/nativeBridge";
import { buildDownloadFilename } from "@/lib/fourcutOutput";
import {
  getUserMediaPreviewUrl,
  getUserMediaTitle,
} from "@/lib/userMediaPreview";
import {
  deleteMedia,
  getMediaDownloadUrl,
  listMyMediaOfMonth,
  listMyMediaPage,
  updateMediaDisplayName,
} from "@/lib/userMediaApi";
import type { UserMedia } from "@/lib/api-types";
import { SegmentButton } from "@/components/ui/SegmentButton";
import { usePreparedPhotoFile } from "@/hooks/usePreparedPhotoFile";
import { isReversedRange, useMediaSearch } from "@/hooks/useMediaSearch";
import { PhotoShareSheet } from "@/components/share/PhotoShareSheet";
import { LoadFailed } from "@/components/ui/LoadFailed";

type ViewMode = "grid" | "calendar";

/**
 * 화면 맨 위 한 줄짜리 알림. 성공만이 아니라 실패도 여기로 말한다.
 *
 * 예전에는 다운로드·공유·삭제 실패를 `alert()` 로 알렸다. 브라우저 모달은 이 디자인의
 * 것이 아닌 데다, 확인을 누르기 전까지 방금 바뀐 화면을 가린다 — 마이페이지가 같은
 * 이유로 걷어낸 방식이다(app/mypage/page.tsx). 성공(초록)과 실패를 같은 색으로 그리지
 * 않으려고 종류를 함께 들고 다닌다. 크게 보는 화면이 열려 있으면 그 안에서 말한다.
 */
type Notice = HistoryNoticeValue;

/**
 * 크게 보는 사진은 주소에 둔다 — `/history?photo=<mediaId>`.
 *
 * 화면 상태로만 두면 뒤로가기(브라우저, 앱의 하드웨어 버튼 — 셸은 WebView 의 goBack 을 부른다)가
 * 보기 화면을 닫지 않고 기록 화면째 떠나 버린다. 열 때 기록을 하나 쌓고(pushState), 옆 사진으로
 * 넘길 때는 그 자리를 바꾼다(replaceState) — 몇 장을 넘겨 봤든 뒤로 한 번이면 목록이다.
 * Next 는 직접 쌓은 기록에도 자기 상태를 붙여 두고 같은 화면 안에서 되돌린다(app-router 의 history 패치).
 */
const PHOTO_PARAM = "photo";

/**
 * 달력에서 연 보기는 그날 사진만 넘겨 본다(2026-12-03 「달력에서 누르면 그 날만 보이게」) — `&day=YYYY-MM-DD`.
 * 주소에 두는 까닭은 PHOTO_PARAM 과 같다. 뒤로·앞으로 가도 같은 날 안에서 열린다.
 */
const DAY_PARAM = "day";

function readPhotoParam(): number | null {
  const raw = new URLSearchParams(window.location.search).get(PHOTO_PARAM);
  const id = raw ? Number(raw) : Number.NaN;
  return Number.isInteger(id) && id > 0 ? id : null;
}

function readDayParam(): string | null {
  const raw = new URLSearchParams(window.location.search).get(DAY_PARAM);
  return raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null;
}

function photoSearch(mediaId: number, day: string | null) {
  return `?${PHOTO_PARAM}=${mediaId}${day ? `&${DAY_PARAM}=${day}` : ""}`;
}

/**
 * 상한을 넘겨 클라이언트가 끊은 삭제인가(lib/userMediaApi.ts 의 `MediaDeleteTimeoutError`).
 *
 * 클래스가 아니라 `name` 으로 본다 — 이 화면의 테스트는 `@/lib/userMediaApi` 를 통째로
 * 목으로 갈아 끼우고, 그러면 import 한 클래스가 undefined 가 되어 `instanceof` 가 터진다.
 * clientApi 가 AbortError 를 name 으로 가려내는 것과 같은 방식이다.
 */
function isDeleteTimeoutError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: unknown }).name === "MediaDeleteTimeoutError"
  );
}

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
const MONTH_KO = [
  "1월",
  "2월",
  "3월",
  "4월",
  "5월",
  "6월",
  "7월",
  "8월",
  "9월",
  "10월",
  "11월",
  "12월",
];

function getMediaExtension(item: UserMedia) {
  const candidates = [item.downloadUrl, item.s3Key];

  for (const candidate of candidates) {
    if (!candidate) continue;

    const normalized = candidate.split("?")[0] ?? candidate;
    const match = normalized.match(/\.([a-z0-9]+)$/i);
    if (match?.[1]) {
      return match[1].toLowerCase();
    }
  }

  return "png";
}

function getItemTime(item: UserMedia) {
  return serverDateTimeToMillis(item.createdAt);
}

function sortMedia(items: UserMedia[]) {
  return [...items].sort((a, b) => getItemTime(b) - getItemTime(a));
}

/**
 * 날짜를 KST 달력 값으로 읽는다. 기록의 월·일은 기기 시간대가 아니라 KST 로 나눈다 — 달력의 한 달 조회
 * (`?month=`)를 서버가 KST 로 자르기 때문이다(Codex CLI 리뷰 #650). 기기가 UTC 여도 같은 칸에 놓이고, 칸을 눌러
 * 여는 그날 목록(dayKey)도 같은 기준이다.
 */
function kstParts(date: Date) {
  const shifted = new Date(date.getTime() + 9 * 3_600_000);
  return { year: shifted.getUTCFullYear(), month: shifted.getUTCMonth() + 1, day: shifted.getUTCDate() };
}

const pad2 = (value: number) => String(value).padStart(2, "0");

/** YYYY-MM 키에서 delta 달만큼 옮긴 키. */
function shiftMonth(key: string, delta: number) {
  const [year, month] = key.split("-").map(Number);
  const date = new Date(year, month - 1 + delta, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function currentMonthKey() {
  const now = kstParts(new Date());
  return `${now.year}-${pad2(now.month)}`;
}

/** 달력이 보여 줄 달 — 고른 달, 없으면 가장 최근 기록의 달(목록은 최신순), 기록이 없으면 이번 달. */
function activeMonthFor(cursor: string | null, items: UserMedia[]) {
  if (cursor) return cursor;
  for (const item of items) {
    const key = monthKey(item);
    if (key) return key;
  }
  return currentMonthKey();
}

/** YYYY-MM 키 (createdAt 기준). 날짜 정보가 없으면 null. */
function monthKey(item: UserMedia) {
  const date = parseServerDateTime(item.createdAt);
  if (!date) return null;
  if (Number.isNaN(date.getTime())) return null;
  const { year, month } = kstParts(date);
  return `${year}-${pad2(month)}`;
}

function monthLabel(key: string) {
  const [year, month] = key.split("-").map(Number);
  const thisYear = new Date().getFullYear();
  const prefix = year === thisYear ? "" : `${year}년 `;
  return `${prefix}${MONTH_KO[(month ?? 1) - 1]}`;
}

/** YYYY-MM-DD 키 (createdAt 의 KST 날짜). 날짜 정보가 없으면 null. */
function dayKey(item: UserMedia) {
  const date = parseServerDateTime(item.createdAt);
  if (!date || Number.isNaN(date.getTime())) return null;
  const { year, month, day } = kstParts(date);
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

/** 사진 아래의 날짜 — "11.02". 값이라 모노로 세운다. */
function stripDate(item: UserMedia) {
  const date = parseServerDateTime(item.createdAt);
  if (!date || Number.isNaN(date.getTime())) return null;
  const { month, day } = kstParts(date);
  return `${pad2(month)}.${pad2(day)}`;
}

/** createdAt 기준 월별 그룹. 날짜 없는 항목은 '기타'로 마지막에 묶는다. */
function groupByMonth(items: UserMedia[]) {
  const map = new Map<string, UserMedia[]>();
  for (const item of items) {
    const key = monthKey(item) ?? "unknown";
    const bucket = map.get(key);
    if (bucket) bucket.push(item);
    else map.set(key, [item]);
  }

  return [...map.keys()]
    .sort((a, b) => {
      if (a === "unknown") return 1;
      if (b === "unknown") return -1;
      return a < b ? 1 : -1;
    })
    .map((key) => ({ key, items: map.get(key) ?? [] }));
}

function MediaThumb({ item }: { item: UserMedia }) {
  const previewUrl = getUserMediaPreviewUrl(item);

  /*
    사진을 칸 안에 인화물처럼 놓는다. 칸은 3:4 로 고정해 사진이 늦게 와도 목록이 밀리지 않고(#media- 스크롤이 어긋나지 않는다),
    사진은 자르지도 늘이지도 않아 세로 띠는 띠로, 가로 사진은 가로로 보인다. 칸에 테두리를 두르지 않는다 — 이 화면의 주인공은 사진이다.

    카드 전체가 버튼이라 span 으로 짓는다(버튼 안에는 div 를 둘 수 없다). 이름은 카드 글자가 읽으므로 사진의 alt 는 비운다.
  */
  return (
    <span className="relative block aspect-3/4">
      {/* 안쪽을 띄워 둔다 — 그냥 두면 큰 사진이 칸을 키워(aspect-ratio 의 min-height:auto) 줄이 어긋난다. */}
      <span className="absolute inset-0 flex items-center justify-center">
        {previewUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={previewUrl}
            alt=""
            loading="lazy"
            className="max-h-full max-w-full rounded-md object-contain shadow-[0_10px_24px_rgba(0,0,0,0.28)]"
          />
        ) : (
          // 카드 버튼의 이름(제목·날짜)에 섞여 읽히지 않게 한다.
          <span
            aria-hidden
            className="grid h-full w-full place-items-center rounded-xl bg-(--hc-surface-muted) px-2 text-center text-[11px] text-(--hc-muted)"
          >
            미리보기를 준비하는 중이에요.
          </span>
        )}
      </span>
    </span>
  );
}

/** 한 번에 받는 기록 장수. 폰 두 줄 그리드로 대여섯 화면 — 첫 화면은 빨리, 내리는 동안 다음이 온다. */
const PAGE_SIZE = 30;

/** 받은 목록에 새 페이지를 붙인다. 지운 뒤 다시 받은 페이지와 겹치는 것은 한 번만 둔다. */
function mergeMedia(current: UserMedia[], incoming: UserMedia[]) {
  const seen = new Set(current.map((item) => item.mediaId));
  return sortMedia([...current, ...incoming.filter((item) => !seen.has(item.mediaId))]);
}

export default function HistoryPage() {
  const [view, setView] = useState<ViewMode>("grid");
  const [sourceDialogOpen, setSourceDialogOpen] = useState(false);
  const [items, setItems] = useState<UserMedia[]>([]);
  // 서버에 있는 전체 장수(totalElements). 받은 장수가 이보다 적으면 더 받을 것이 있다.
  const [total, setTotal] = useState(0);
  /*
    서버 목록에서 어디까지 읽었나(오프셋). 받은 장수(items.length)와 다르다 — 그 사이 다른 기기에서 새 사진이 생기면
    서버 순서가 밀려 겹쳐 받은 것이 걸러지고, 장수로 다음 페이지를 정하면 같은 페이지만 되풀이하다 멈췄다(Codex CLI
    리뷰 #650). 받을 때마다 읽은 자리만큼 나아가고, 지우면 한 칸 당긴다.
  */
  const [serverOffset, setServerOffset] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  /*
    달력이 받은 달들. 그리드 목록(items)과 따로 둔다 — 그리드는 최신부터 이어 받은 앞부분이라, 지난달 것을
    섞으면 다음 페이지 번호가 어긋난다. 지우기·이름 바꾸기는 양쪽에 같이 반영한다(updateMedia).
  */
  const [monthMedia, setMonthMedia] = useState<Record<string, UserMedia[] | "loading" | "error">>({});
  const [moreError, setMoreError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Notice | null>(null);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);
  // 공유 창에 올린 사진(components/share/PhotoShareSheet.tsx). 보기 화면 위에 아래에서 올라온다.
  const [shareTarget, setShareTarget] = useState<UserMedia | null>(null);
  // 이름 바꾸기는 카드 안이 아니라 다이얼로그에서 한다(SingleFieldDialog 주석 참고).
  // 대상 자체를 들고 있어야 다이얼로그가 지금 이름을 초깃값으로 받을 수 있다.
  const [renameTarget, setRenameTarget] = useState<UserMedia | null>(null);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [savingNameId, setSavingNameId] = useState<number | null>(null);
  // 삭제는 되돌릴 수 없다. 한 번 더 묻는 대상(카드)을 들고 있는다.
  const [deleteTarget, setDeleteTarget] = useState<UserMedia | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [monthCursor, setMonthCursor] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  // 크게 보는 사진(PHOTO_PARAM 주석). `?photo=` 로 들어오면 목록이 온 뒤 그 사진이 열린다.
  // 서버에서 그릴 때는 주소를 모르지만, 목록이 비어 있어 보기 화면도 그리지 않으니 어긋나지 않는다.
  const [photoId, setPhotoId] = useState<number | null>(() =>
    typeof window === "undefined" ? null : readPhotoParam(),
  );
  // 달력에서 열었으면 그날(DAY_PARAM). 그리드에서 열었으면 null — 모든 기록을 넘겨 본다.
  const [photoDay, setPhotoDay] = useState<string | null>(() =>
    typeof window === "undefined" ? null : readDayParam(),
  );

  /*
    기록 검색(BE #91, 2026-12-04 돋보기로 여는 검색). 열어도 조건이 없으면 그리드가 그대로 보인다.
    이름은 입력이 멈추고 0.3초 뒤에 찾는다 — 글자마다 서버를 부르지 않게.
  */
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  const [searchTitle, setSearchTitle] = useState("");
  const [searchStart, setSearchStart] = useState("");
  const [searchEnd, setSearchEnd] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setSearchTitle(searchInput.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);
  const searchQuery = useMemo(
    () => ({ title: searchTitle, startDate: searchStart, endDate: searchEnd }),
    [searchTitle, searchStart, searchEnd],
  );
  const rangeReversed = isReversedRange(searchQuery);
  /*
    검색 결과에서 연 사진이면 그때의 검색 조건(searchKeyOf). 그 조건의 결과끼리 넘겨 본다. 방문 기록에도 실어
    앞으로가기에서 되살리고, 지금 조건과 다르면(그새 검색어를 바꿨거나 닫았다) 그리드 목록에서 찾는다(Codex CLI 리뷰 #657).
  */
  const [photoSearchKey, setPhotoSearchKey] = useState<string | null>(null);
  const searchKey = searchKeyOf(searchQuery);

  // 뒤로·앞으로 가면 주소를 다시 읽는다.
  useEffect(() => {
    const onPopState = () => {
      setPhotoId(readPhotoParam());
      setPhotoDay(readDayParam());
      // 검색 결과에서 연 사진이었는지도 기록에서 되살린다. 그새 검색을 닫았으면 아래 viewFromSearch 가 그리드로 돌린다.
      const fromSearch: unknown = window.history.state?.fromSearch;
      setPhotoSearchKey(typeof fromSearch === "string" ? fromSearch : null);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadItems() {
      setLoading(true);
      setError(null);

      try {
        // 첫 페이지만 받는다. 나머지는 내리면서(아래 loadMore) 받는다.
        const page = await listMyMediaPage(0, PAGE_SIZE);

        if (!cancelled) {
          setItems(sortMedia(page.items));
          setTotal(page.total);
          setServerOffset(page.items.length);
          setMoreError(false);
        }
      } catch (loadError) {
        console.error(loadError);
        if (!cancelled) {
          setItems([]);
          setTotal(0);
          setServerOffset(0);
          setError(
            getUserFacingApiErrorMessage(loadError, "기록을 불러오지 못했어요."),
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadItems();

    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  // 성공만 잠깐 떴다 사라진다. 실패는 남긴다 — 사용자가 무엇을 해야 하는지 읽을 시간이
  // 필요하고, 대개 다시 시도해야 한다(마이페이지와 같은 규칙).
  useEffect(() => {
    if (feedback?.kind !== "ok") return undefined;

    const timeoutId = window.setTimeout(() => {
      setFeedback(null);
    }, 2400);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [feedback]);

  /**
   * 홈의 「최근 기록」 카드가 `/history#media-<id>` 로 들어온다.
   *
   * SPA 이동이라 첫 렌더는 아직 불러오는 중이고 `media-<id>` 요소가 없다. 브라우저·Next 의
   * 해시 스크롤은 그 시점에 한 번 시도하고 끝나서, 목록이 그려진 뒤에는 아무 일도 일어나지
   * 않는다. 결국 어느 카드를 눌러도 목록 맨 위였다. 목록이 채워진 뒤에 직접 찾아 옮긴다.
   */
  const scrolledToHashRef = useRef<string | null>(null);
  useEffect(() => {
    if (loading || items.length === 0) return;

    const hash = window.location.hash;
    if (!hash || !hash.startsWith("#media-")) return;
    // 같은 해시로 두 번 옮기지 않는다(목록이 갱신될 때마다 화면이 튀지 않게).
    if (scrolledToHashRef.current === hash) return;

    const target = document.getElementById(hash.slice(1));
    if (!target) return;

    scrolledToHashRef.current = hash;
    target.scrollIntoView({ block: "center" });
  }, [loading, items, view]);

  const hasMore = !loading && !error && serverOffset < total;

  /*
    다음 페이지. 페이지 번호는 읽은 자리(serverOffset)로 정한다. 지워서 자리가 페이지 경계에서 어긋나면 앞 페이지를
    다시 받게 되는데, 겹친 것은 mergeMedia 가 걸러낸다.
  */
  const loadingMoreRef = useRef(false);
  /*
    받는 동안 지운 사진과 바꾼 이름. 늦게 온 응답(다음 페이지·한 달 목록)은 요청 전 모습이라, 그대로 붙이면 지운
    사진이 되살아나고 이름이 되돌아간다(Codex CLI 리뷰 #650). 응답을 붙이기 전에 이것으로 고친다.
  */
  const deletedIdsRef = useRef(new Set<number>());
  /*
    지우기를 시작한 수와 끝난 수(누적, 성공·실패 무관). 페이지를 받는 동안 지운 만큼 다음 자리를 당긴다 — 한 장을
    건너뛰느니 한 장을 겹쳐 받는다. 끝난 뒤가 아니라 **시작할 때** 센다 — 서버가 삭제를 반영한 뒤 DELETE 응답보다
    다음 페이지 응답이 먼저 오면, 끝난 뒤에 세는 방식은 그 삭제를 놓친다(#653).
  */
  const deleteStartedRef = useRef(0);
  const deleteSettledRef = useRef(0);
  const renamedRef = useRef(new Map<number, string>());
  const reconcile = useCallback(
    (list: UserMedia[]) =>
      list
        .filter((item) => !deletedIdsRef.current.has(item.mediaId))
        .map((item) => {
          const name = renamedRef.current.get(item.mediaId);
          return name === undefined ? item : { ...item, displayName: name };
        }),
    [],
  );
  const search = useMediaSearch(searchQuery, reconcile);
  const searching = searchOpen && search.enabled;
  // 검색 결과에서 연 사진이라도 검색이 닫혔으면(앞으로가기 등) 그리드 목록에서 찾는다(Codex CLI 리뷰 #657).
  const viewFromSearch = searching && photoSearchKey === searchKey;

  const loadMore = useCallback(async () => {
    if (loadingMoreRef.current || !hasMore) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setMoreError(false);
    try {
      const pageIndex = Math.floor(serverOffset / PAGE_SIZE);
      // 요청 시작에 진행 중이던 삭제와, 받는 동안 시작된 삭제. 시작 전에 끝난 삭제는 serverOffset 에 이미 반영됐다.
      const settledBefore = deleteSettledRef.current;
      const page = await listMyMediaPage(pageIndex, PAGE_SIZE);
      const deletedMeanwhile = deleteStartedRef.current - settledBefore;
      const incoming = reconcile(page.items);
      // 지금 목록에 붙인다(요청 전 목록이 아니라) — 받는 동안의 지우기·이름 바꾸기를 지키려고.
      setItems((current) => mergeMedia(current, incoming));
      // 빈 페이지면 끝이다 — 서버 전체 장수가 어긋나 있어도 같은 자리를 끝없이 부르지 않게.
      // 받는 동안 지웠으면 서버가 지운 뒤 목록으로 답했을 수 있다 — 그러면 경계의 한 장이 이번 응답 앞쪽으로 당겨져
      // 빠진다. 이번 요청의 시작보다 앞에서 다시 받는다(겹친 것은 걸러진다). 이슈 #651.
      const nextOffset =
        deletedMeanwhile > 0
          ? Math.max(0, pageIndex * PAGE_SIZE - deletedMeanwhile)
          : pageIndex * PAGE_SIZE + page.items.length;
      setServerOffset(nextOffset);
      // 단 받는 동안 지웠으면 빈 것은 앞으로 당겨진 탓일 수 있다 — 서버 장수를 믿고 앞에서 다시 받는다(Codex CLI 리뷰 #657).
      setTotal(page.items.length === 0 && deletedMeanwhile <= 0 ? nextOffset : page.total);
    } catch (loadError) {
      console.error(loadError);
      setMoreError(true);
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [hasMore, serverOffset, reconcile]);

  /*
    더 받아야 하는 때.
    - `?photo=`·`#media-` 로 들어왔는데 그 사진이 아직 안 왔다.
    - 크게 보며 가장 오래된 받은 사진에 닿았다 — 앞 사진을 미리 받아 둔다.
    실패하면 저절로 다시 부르지 않는다(아래 「다시 불러오기」).
  */
  const hashMediaId = typeof window === "undefined" ? null : window.location.hash.match(/^#media-(\d+)$/)?.[1];
  const gridPhotoId = viewFromSearch ? null : photoId;
  const needMore =
    (gridPhotoId !== null && photoDay === null && !items.some((item) => item.mediaId === gridPhotoId)) ||
    (hashMediaId != null && !items.some((item) => String(item.mediaId) === hashMediaId)) ||
    (gridPhotoId !== null && photoDay === null && items[items.length - 1]?.mediaId === gridPhotoId);
  useEffect(() => {
    if (!needMore || !hasMore || moreError || loadingMore) return;
    // 비동기 IIFE 로 감싼다 — 이펙트 본문에서 곧바로 setState 하는 모양이면 react-hooks/set-state-in-effect 가 잡는다.
    void (async () => {
      await loadMore();
    })();
  }, [needMore, hasMore, moreError, loadingMore, loadMore]);

  /*
    그리드 끝이 보이기 조금 전에 다음 페이지를 부른다.
    끝 표시는 상태 ref 로 받는다 — 검색을 열고 닫거나 첫 목록이 늦게 와서 그 요소가 새로 그려질 때마다 관찰자를 다시
    붙여야 하는데, 그 시점을 의존성으로 하나하나 맞추면 빠뜨린다(Codex CLI 리뷰 #657).
  */
  const [gridSentinel, setGridSentinel] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    const node = gridSentinel;
    if (!node || !hasMore || moreError || typeof IntersectionObserver === "undefined") return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void loadMore();
      },
      { rootMargin: "600px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [gridSentinel, hasMore, moreError, loadMore]);

  // 검색 결과 끝에서도 다음 페이지를 부른다. 크게 보며 받은 것 중 가장 오래된 결과에 닿아도 미리 받는다.
  const [searchSentinel, setSearchSentinel] = useState<HTMLDivElement | null>(null);
  const { hasMore: searchHasMore, moreError: searchMoreError, loadMore: loadMoreSearch } = search;
  useEffect(() => {
    const node = searchSentinel;
    if (!node || !searchHasMore || searchMoreError || typeof IntersectionObserver === "undefined") return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void loadMoreSearch();
      },
      { rootMargin: "600px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [searchSentinel, searchHasMore, searchMoreError, loadMoreSearch]);
  // 그리드의 needMore 와 같다 — 연 사진이 아직 안 왔거나(앞으로가기로 되살린 둘째 페이지 사진), 가장 오래된 받은 결과다.
  const searchNeedsMore =
    viewFromSearch &&
    photoId !== null &&
    (!search.items.some((item) => item.mediaId === photoId) ||
      search.items[search.items.length - 1]?.mediaId === photoId);
  useEffect(() => {
    if (!searchNeedsMore || !searchHasMore || searchMoreError || search.loadingMore) return;
    void (async () => {
      await loadMoreSearch();
    })();
  }, [searchNeedsMore, searchHasMore, searchMoreError, search.loadingMore, loadMoreSearch]);

  /** 그리드 목록·달력이 받은 달들·검색 결과에 같은 변경을 건다(지우기·이름 바꾸기). 지웠으면 그 사진 번호를 준다. */
  const { update: updateSearch, items: searchItems } = search;
  const updateMedia = useCallback((change: (list: UserMedia[]) => UserMedia[], removedId?: number) => {
    updateSearch(change, removedId !== undefined && searchItems.some((item) => item.mediaId === removedId));
    setItems(change);
    setMonthMedia((current) =>
      Object.fromEntries(
        Object.entries(current).map(([key, value]) => [key, Array.isArray(value) ? change(value) : value]),
      ),
    );
  }, [searchItems, updateSearch]);

  /*
    달력은 보는 달만 받는다(BE month 필터). `?photo=&day=` 로 들어오면 그날의 달을 받는다.
    한 번 받은 달은 다시 받지 않는다 — 다시 불러오기를 누르거나 화면을 새로 열 때만.
  */
  // 보는 달과 열어 둔 사진의 달은 따로 받는다 — 주소에 남은 지난 사진의 달이 달력을 붙잡지 않게(Codex CLI 리뷰 #650).
  const calendarMonth = view === "calendar" ? activeMonthFor(monthCursor, items) : null;
  const photoMonth = photoDay ? photoDay.slice(0, 7) : null;
  // 같은 달을 두 번 부르지 않는다(개발 모드의 이펙트 두 번 실행 포함). 다시 불러오기는 지우고 부른다.
  const monthRequestsRef = useRef(new Set<string>());
  const loadMonth = useCallback(
    async (month: string) => {
      // 이펙트 안에서 곧바로 setState 하지 않도록 한 틈 넘긴다(react-hooks/set-state-in-effect).
      await Promise.resolve();
      setMonthMedia((current) => ({ ...current, [month]: "loading" }));
      try {
        const list = sortMedia(reconcile(await listMyMediaOfMonth(month)));
        setMonthMedia((current) => ({ ...current, [month]: list }));
      } catch (loadError) {
        console.error(loadError);
        monthRequestsRef.current.delete(month);
        setMonthMedia((current) => ({ ...current, [month]: "error" }));
      }
    },
    [reconcile],
  );
  /** 못 받은 달을 비워 다시 부르게 한다(위 이펙트가 받는다). */
  const retryMonth = useCallback((month: string) => {
    setMonthMedia((current) => {
      const next = { ...current };
      delete next[month];
      return next;
    });
  }, []);
  useEffect(() => {
    if (loading || error) return;
    for (const month of new Set([calendarMonth, photoMonth])) {
      if (!month || monthMedia[month] !== undefined || monthRequestsRef.current.has(month)) continue;
      monthRequestsRef.current.add(month);
      void loadMonth(month);
    }
  }, [calendarMonth, photoMonth, loading, error, monthMedia, loadMonth]);

  const groups = useMemo(() => groupByMonth(items), [items]);

  /*
    기록이 없는 달로도 넘어간다(2026-12-04 「달력은 없어도 돌아갈 수 있고」). 예전에는 기록이 있는 달끼리만 오갔다.
    처음 열면 가장 최근에 남긴 달, 기록이 하나도 없으면 이번 달이다. 미래로는 가지 않는다(CalendarView).
  */
  const activeMonth = activeMonthFor(monthCursor, items);

  /*
    크게 볼 때 넘겨 보는 목록. 목록 화면과 같은 순서(최신 먼저)라 다음 장(왼쪽으로 밀기·오른쪽 화살표)이 더 오래된
    사진이다(2026-12-04 「최신꺼면 … 그래도 오른쪽으로 넘기게 하는게 맞지않을까」). 번호는 그대로 몇 번째로 남긴
    기록인지 — 최근 것이 뒷번호다(2026-12-03 「최근에 찍은게 뒷번호여야」). 그래서 넘길수록 번호가 줄어든다.
    달력에서 열었으면 그날 사진만 넘긴다.
  */
  const viewerItems = useMemo(() => {
    // 달력에서 연 날은 그 달을 받아 둔 목록에서 고른다(그리드 목록에는 지난달이 아직 없을 수 있다).
    const monthList = photoDay ? monthMedia[photoDay.slice(0, 7)] : undefined;
    const scoped = viewFromSearch
      ? searchItems
      : photoDay
        ? (Array.isArray(monthList) ? monthList : []).filter((item) => dayKey(item) === photoDay)
        : items;
    return scoped;
  }, [items, photoDay, monthMedia, viewFromSearch, searchItems]);

  // 없는 사진(지워졌거나 아직 목록이 안 왔다)을 가리키면 보기 화면을 그리지 않는다.
  const photoIndex =
    photoId === null ? -1 : viewerItems.findIndex((item) => item.mediaId === photoId);
  const viewing = photoIndex >= 0;

  // 보고 있는 사진을 공유할 파일로 미리 받아 둔다(hooks/usePreparedPhotoFile.ts). 옆 사진으로 넘기면 그 사진을 받는다.
  const viewingItem = viewing ? viewerItems[photoIndex] : null;
  const viewingFilename = viewingItem
    ? buildDownloadFilename(getUserMediaTitle(viewingItem), getMediaExtension(viewingItem))
    : "";
  const viewingFile = usePreparedPhotoFile(viewingItem?.viewUrl?.trim() || null, viewingFilename);

  /** `day` 를 주면 그날 사진만 넘겨 본다(달력). */
  const openPhoto = useCallback((item: UserMedia, day: string | null = null, fromSearch = false) => {
    // 목록에서 남은 지난 결과를 사진 위로 끌고 가지 않는다.
    setFeedback(null);
    setPhotoId(item.mediaId);
    setPhotoDay(day);
    const key = fromSearch ? searchKey : null;
    setPhotoSearchKey(key);
    window.history.pushState({ historyPhoto: true, fromSearch: key }, "", photoSearch(item.mediaId, day));
  }, [searchKey]);

  const showPhotoAt = useCallback(
    (index: number) => {
      const item = viewerItems[index];
      if (!item) return;
      setPhotoId(item.mediaId);
      // 이 화면에서 쌓은 기록인지는 그대로 들고 간다 — 닫을 때 되돌릴지 고르는 표시다.
      window.history.replaceState(
        {
          historyPhoto: window.history.state?.historyPhoto === true,
          fromSearch: window.history.state?.fromSearch ?? null,
        },
        "",
        photoSearch(item.mediaId, photoDay),
      );
    },
    [viewerItems, photoDay],
  );

  const closePhoto = useCallback(() => {
    setPhotoId(null);
    setPhotoDay(null);
    setPhotoSearchKey(null);
    // 이 화면에서 연 것이면 쌓은 기록을 되돌린다 — 닫기와 뒤로가기가 같은 자리에 닿게.
    // `?photo=` 주소로 바로 들어왔으면 되돌릴 기록이 이 화면 것이 아니니 주소만 지운다.
    if (window.history.state?.historyPhoto === true) window.history.back();
    else window.history.replaceState({}, "", window.location.pathname);
  }, []);

  const handleDownload = async (item: UserMedia) => {
    setDownloadingId(item.mediaId);

    try {
      const url = await getMediaDownloadUrl(item.mediaId);
      await downloadFromUrl(
        url,
        buildDownloadFilename(getUserMediaTitle(item), getMediaExtension(item)),
      );
    } catch (downloadError) {
      console.error(downloadError);
      setFeedback({
        kind: "error",
        // 네이티브 안내를 먼저 본다 — 사진첩 권한이 막힌 실패는 재시도로 풀리지 않아
        // 폴백 문구("잠시 후 다시 시도해 주세요")가 거짓말이 된다(lib/nativeBridge.ts).
        // 문구는 결과 화면과 한 벌로 맞춘다(app/create/result/page.tsx) — 같은 실패를
        // 두 화면이 다르게 말하지 않는다.
        text: `이미지를 다운로드하지 못했어요. ${
          getNativeSaveErrorMessage(downloadError) ??
          getUserFacingApiErrorMessage(
            downloadError,
            "잠시 후 다시 시도해 주세요.",
          )
        }`,
      });
    } finally {
      setDownloadingId(null);
    }
  };

  const handleStartRename = (item: UserMedia) => {
    setRenameTarget(item);
    setRenameError(null);
  };

  // 다이얼로그가 마운트될 때마다 포커스를 잡으므로, 닫기 함수는 값이 바뀌지 않아야 한다.
  // 인라인 화살표로 넘기면 페이지가 다시 그려질 때마다 포커스가 첫 컨트롤로 튄다.
  const handleCloseRename = useCallback(() => {
    setRenameTarget(null);
    setRenameError(null);
  }, []);

  const handleSaveName = async (item: UserMedia, nextName: string) => {
    setSavingNameId(item.mediaId);
    setRenameError(null);
    // 검색 결과 안의 사진이면, 새 이름이 검색어에서 빠질 수 있다 — 그 사이 받는 다음 페이지가 경계를 놓치지 않게 센다.
    const inSearch = searchItems.some((current) => current.mediaId === item.mediaId);
    if (inSearch) search.beginChange();

    try {
      const updated = await updateMediaDisplayName(item.mediaId, nextName);
      const resolvedName = updated.displayName?.trim() || nextName;
      renamedRef.current.set(item.mediaId, resolvedName);
      /*
        검색어와 맞지 않는 이름이 됐으면 서버의 검색 결과에서 빠진다 — 다음 자리를 한 칸 당긴다(Codex CLI 리뷰 #657).
        화면에서는 바로 지우지 않는다 — 방금 이름을 바꾼 사진이 눈앞에서 사라지면 무슨 일인지 모른다. 다음 검색부터 빠진다.
      */
      if (inSearch && !search.matchesTitle(updated.displayName?.trim() || resolvedName)) {
        search.update((list) => list, true);
      }

      updateMedia((list) =>
        list.map((currentItem) =>
          currentItem.mediaId === item.mediaId
            ? { ...currentItem, displayName: resolvedName }
            : currentItem,
        ),
      );
      setRenameTarget(null);
      setFeedback({ kind: "ok", text: "이름을 바꿨어요." });
    } catch (error_) {
      console.error(error_);
      // 다이얼로그를 연 채로 사유를 보여 준다 — 뒤편 안내는 가려서 보이지 않는다.
      setRenameError(
        getUserFacingApiErrorMessage(error_, "이름을 바꾸지 못했어요."),
      );
    } finally {
      if (inSearch) search.settleChange();
      setSavingNameId(null);
    }
  };

  /**
   * 사진 삭제.
   *
   * 서버가 지운 뒤 목록에서도 뺀다. 다시 불러오지 않고 손으로 빼는 이유는, 재조회하면 내려 받아 둔
   * 페이지들을 다시 받아야 해서 한 장 지우자고 치를 값이 아니어서다. 전체 장수(total)도 하나 줄인다.
   *
   * 404 를 실패로 보여 주지 않는다 — 이미 없는 사진을 지우려 한 것이고, 사용자가 원한
   * 상태(목록에 없음)는 이미 이뤄졌다. 화면에서만 빼면 된다.
   */
  const handleDelete = async (item: UserMedia) => {
    setDeletingId(item.mediaId);
    // 지운 사진을 보던 화면은 닫고 목록에서 결과를 말한다. 지우는 동안에는 확인 창이 막고
    // 있어 다른 사진으로 넘어갈 수 없으니, 시작할 때 보던 사진이 곧 지운 사진이다.
    const closeIfViewing = () => {
      if (photoId === item.mediaId) closePhoto();
    };
    deleteStartedRef.current += 1;
    const inSearch = searchItems.some((current) => current.mediaId === item.mediaId);
    if (inSearch) search.beginChange();
    try {
      await deleteMedia(item.mediaId);
      deletedIdsRef.current.add(item.mediaId);
      updateMedia(
        (list) => list.filter((currentItem) => currentItem.mediaId !== item.mediaId),
        item.mediaId,
      );
      setTotal((current) => Math.max(0, current - 1));
      setServerOffset((current) => Math.max(0, current - 1));
      setDeleteTarget(null);
      closeIfViewing();
      setFeedback({ kind: "ok", text: "사진을 지웠어요." });
    } catch (error_) {
      console.error(error_);
      /*
        상한을 넘겨 클라이언트가 끊은 삭제(userMediaApi.ts 의 DELETE_DEADLINE_MS).

        "지우지 못했어요"라고 하지 않는다 — 끊긴 쪽에서는 요청이 서버까지 갔는지 알 수
        없어서, 실제로는 지워졌을 수 있다. 그렇게 말해 두면 다음 새로고침에서 사라진
        사진을 본 사용자가 화면을 못 믿게 된다. 같은 이유로 목록에서도 빼지 않는다 —
        반대 방향의 같은 거짓말이다. 확인할 자리(새로고침)만 알려 준다.
      */
      if (isDeleteTimeoutError(error_)) {
        setDeleteTarget(null);
        setFeedback({
          kind: "error",
          text: "응답이 없어 삭제 결과를 확인하지 못했어요. 잠시 후 목록을 새로고침해 확인해 주세요.",
        });
        return;
      }

      const { status } = getApiErrorDetails(error_);
      if (status === 404) {
        deletedIdsRef.current.add(item.mediaId);
        updateMedia(
          (list) => list.filter((currentItem) => currentItem.mediaId !== item.mediaId),
          item.mediaId,
        );
        setTotal((current) => Math.max(0, current - 1));
        setServerOffset((current) => Math.max(0, current - 1));
        setDeleteTarget(null);
        closeIfViewing();
        setFeedback({ kind: "ok", text: "이미 지워진 사진이에요." });
        return;
      }
      // 확인 창을 닫고 배너로 말한다. 다이얼로그 안에 남기는 편이 낫지만 ConfirmDialog
      // 에는 실패를 그릴 자리가 없고(SingleFieldDialog 의 `error` 같은 것), 연 채로
      // 배너를 띄우면 그 배너가 다이얼로그에 가려 아무것도 보이지 않는다. 이름 바꾸기와
      // 달리 여기서는 잃을 입력값도 없다.
      setDeleteTarget(null);
      setFeedback({
        kind: "error",
        text: getUserFacingApiErrorMessage(error_, "사진을 지우지 못했어요."),
      });
    } finally {
      deleteSettledRef.current += 1;
      if (inSearch) search.settleChange();
      setDeletingId(null);
    }
  };

  return (
    <main className="hc-page-app min-h-dvh pb-[calc(90px+env(safe-area-inset-bottom))] text-(--hc-text) lg:pb-0">
      <AppNav />

      <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 py-5 sm:py-6 lg:gap-6 lg:py-8">
        {/* 헤더 + 뷰 토글 */}
        <header className="flex flex-col gap-4 pt-1 lg:flex-row lg:items-end lg:justify-between lg:pt-3">
          {/* 부제는 두지 않는다 — 개수는 달마다 붙은 「N컷」이 이미 말하고, 보관 기간은
              정작 필요한 자리(기록이 없을 때)에서 따로 안내한다. 늘 떠 있으면 자기
              사진을 보러 온 화면 맨 위에서 요금제부터 읽게 된다. */}
          {searchOpen ? (
            <SearchBar
              value={searchInput}
              onChange={setSearchInput}
              startDate={searchStart}
              endDate={searchEnd}
              rangeReversed={rangeReversed}
              onChangeStart={setSearchStart}
              onChangeEnd={setSearchEnd}
              onClose={() => {
                setSearchOpen(false);
                setSearchInput("");
                setSearchTitle("");
                setSearchStart("");
                setSearchEnd("");
              }}
            />
          ) : (
          <h1 className="text-[34px] font-extrabold leading-tight tracking-[-0.03em]">
            기록
          </h1>
          )}

          <div className={`flex flex-wrap items-center gap-2 ${searchOpen ? "hidden lg:flex" : ""}`}>
            {searchOpen ? null : (
              <button
                type="button"
                aria-label="기록 찾기"
                onClick={() => setSearchOpen(true)}
                className="grid h-11 w-11 place-items-center rounded-full text-(--hc-text) active:opacity-60"
              >
                <Search className="h-5.5 w-5.5" />
              </button>
            )}
            <div className="hc-surface-well inline-flex items-center gap-1 rounded-full p-1">
              {(
                [
                  { id: "grid", label: "그리드", Icon: LayoutGrid },
                  { id: "calendar", label: "달력", Icon: CalendarDays },
                ] as const
              ).map(({ id, label, Icon }) => (
                <SegmentButton key={id} active={view === id} onClick={() => setView(id)} Icon={Icon}>
                  {label}
                </SegmentButton>
              ))}
            </div>
          </div>
        </header>

        {/*
            결과는 **지금 보고 있는 자리**에 붙여 둔다.

            배너가 목록보다 위에 있어서, 아래쪽 카드에서 저장·공유·삭제를 누르면 결과가 화면
            밖에 그려졌다 — 390×844 실측으로 맨 아래 카드의 삭제가 실패했을 때 배너 top 이
            -3,917px 이었다. 삭제가 실패하면 확인 창까지 닫히므로(handleDelete) 그 자리에서는
            아무 변화도 보이지 않는다. 맨 위로 끌어올리지는 않는다 — 스크롤을 빼앗으면
            다시 시도할 카드를 놓친다.

            띠에 무대색을 까는 것은 배너 바탕이 8~16% 알파라(globals.css 의 --hc-*-soft-bg)
            아래로 흐르는 사진이 글자에 비쳐서다. 앱 네비와 같은 처리다. 네비(69px)가 뜨는
            lg 에서는 그 아래로 내린다 — z-20 이라 겹치는 1px 은 네비가 덮는다.
            바깥 여백은 안쪽 padding 으로 되돌려, 붙기 전 자리를 예전 그대로 둔다. */}
        {feedback && !viewing ? (
          <div className="sticky top-0 z-20 -mx-4 -my-2 bg-(--hc-surface-soft) px-4 py-2 backdrop-blur-md lg:top-17">
            <HistoryNotice notice={feedback} />
          </div>
        ) : null}

        {/* 날짜가 붙은 사진 주소(?photo=&day=)로 들어왔는데 그 달을 못 받았다. 그리드에서도 말하고 다시 부른다(Codex CLI 리뷰 #650). */}
        {photoMonth && photoMonth !== calendarMonth && monthMedia[photoMonth] === "error" ? (
          <p role="alert" className="flex items-center justify-between gap-3 text-[13px] text-(--hc-danger)">
            사진을 불러오지 못했어요.
            <button
              type="button"
              onClick={() => retryMonth(photoMonth)}
              className="h-11 shrink-0 font-semibold underline underline-offset-4"
            >
              다시 불러오기
            </button>
          </p>
        ) : null}

        {loading ? (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, index) => (
              <div
                key={index}
                className="aspect-3/4 animate-pulse rounded-[18px] bg-(--hc-surface-muted)"
              />
            ))}
          </div>
        ) : error ? (
          // 조회 실패를 빈 상태로 위장하지 않는다. 실패 문구 + 재시도 버튼(홈·저장한 프레임과 같은 모양).
          <LoadFailed message={error} onRetry={() => setReloadKey((prev) => prev + 1)} />
        ) : searchOpen && rangeReversed ? (
          // 기간이 거꾸로면 찾지 않는다. 그 칸이 빨갛고, 아래에는 검색과 무관한 그리드를 보여 주지 않는다.
          null
        ) : searching ? (
          <SearchResults
            search={search}
            sentinelRef={setSearchSentinel}
            onOpenPhoto={(item) => openPhoto(item, null, true)}
          />
        ) : view === "calendar" ? (
          <CalendarView
            monthData={monthMedia[activeMonth]}
            onRetryMonth={() => retryMonth(activeMonth)}
            activeMonth={activeMonth}
            onChangeMonth={setMonthCursor}
            onOpenPhoto={openPhoto}
          />
        ) : items.length === 0 ? (
          <div className="hc-surface-card flex flex-col items-center gap-3 rounded-[20px] border p-8 text-center">
            {/* 빈 화면의 큰 그림 아이콘은 뺐다(2026-11-14) — 문장과 버튼이 할 일을 말한다. */}
            <p className="text-[13px] text-(--hc-muted)">
              저장한 기록이 아직 없어요.
            </p>
            {/* 홈의 큰 카드와 같은 것을 연다 — 같은 뜻의 버튼이 화면마다 다르게
                동작하면 안 된다(여기만 카메라로 직행했다). */}
            <button
              type="button"
              onClick={() => setSourceDialogOpen(true)}
              className="hc-button-primary rounded-full px-5 py-2 text-[13px] font-semibold"
            >
              기록 남기기
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-8">
            {groups.map((group) => (
              <section key={group.key} className="flex flex-col gap-4">
                <div className="flex items-baseline gap-2.5">
                  <h2 className="text-[18px] font-extrabold tracking-tight">
                    {group.key === "unknown" ? "기타" : monthLabel(group.key)}
                  </h2>
                  <span className="font-mono text-[12px] tabular-nums text-(--hc-muted)">
                    {group.items.length}컷
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-4">
                  {group.items.map((item) => (
                    <MediaCard key={item.mediaId} item={item} onOpen={() => openPhoto(item)} />
                  ))}
                </div>
              </section>
            ))}
            {hasMore ? (
              <div ref={setGridSentinel} className="flex min-h-11 items-center justify-center">
                {moreError ? (
                  <button
                    type="button"
                    onClick={() => {
                      setMoreError(false);
                      void loadMore();
                    }}
                    className="hc-button-secondary h-11 rounded-full border px-5 text-[13px] font-semibold"
                  >
                    다시 불러오기
                  </button>
                ) : (
                  <span className="text-[12px] text-(--hc-muted)">
                    {loadingMore ? "더 불러오는 중이에요." : ""}
                  </span>
                )}
              </div>
            ) : null}
          </div>
        )}
      </div>
      <MobileTabBar />
      <RecordSourceDialog
        open={sourceDialogOpen}
        onClose={() => setSourceDialogOpen(false)}
      />
      {/* 아래 두 확인·입력 창보다 먼저 그린다. 창은 보기 화면 위에 뜨고(z-120 > z-110), 겹친 창의
          키보드 임자를 가르는 useModalDialog 는 z-index 가 같으면 문서 순서로 본다. */}
      {viewing ? (
        <HistoryPhotoViewer
          items={viewerItems}
          index={photoIndex}
          // 그리드에서 열었으면 아직 안 받은 오래된 사진까지 센다 — 「3 / 10」이 몇 번째로 남긴 기록인지 맞게.
          total={
            viewFromSearch
              ? Math.max(search.total, viewerItems.length)
              : photoDay === null
                ? Math.max(total, viewerItems.length)
                : undefined
          }
          onRetryOlder={
            viewFromSearch
              ? search.moreError && photoIndex === viewerItems.length - 1
                ? search.retryMore
                : undefined
              : photoDay === null && moreError && photoIndex === viewerItems.length - 1
                ? () => {
                    setMoreError(false);
                    void loadMore();
                  }
                : undefined
          }
          notice={feedback}
          downloading={downloadingId === photoId}
          covered={Boolean(renameTarget || deleteTarget || shareTarget)}
          onIndexChange={showPhotoAt}
          onClose={closePhoto}
          onDownload={(item) => void handleDownload(item)}
          onShare={setShareTarget}
          onRename={handleStartRename}
          onDelete={setDeleteTarget}
        />
      ) : null}
      {shareTarget ? (
        <PhotoShareSheet
          open
          onClose={() => setShareTarget(null)}
          mediaId={shareTarget.mediaId}
          title={getUserMediaTitle(shareTarget)}
          thumbnailSrc={getUserMediaPreviewUrl(shareTarget)}
          photo={{
            file: shareTarget.mediaId === viewingItem?.mediaId ? viewingFile : null,
            // 앱이 사진을 받을 주소. 다운로드 URL은 Content-Disposition: attachment가 박혀 있어
            // 인라인 조회 URL을 먼저 쓴다(둘 다 24시간 유효).
            getUrl: async () =>
              (await getImageUrlByKey(shareTarget.s3Key)) ??
              (await getMediaDownloadUrl(shareTarget.mediaId)),
            filename: buildDownloadFilename(getUserMediaTitle(shareTarget), getMediaExtension(shareTarget)),
          }}
        />
      ) : null}
      {deleteTarget ? (
        <ConfirmDialog
          title="이 사진을 지울까요?"
          description={`"${getUserMediaTitle(deleteTarget)}" 를 지워요. 지운 사진은 되돌릴 수 없어요.`}
          confirmLabel="지우기"
          runningLabel="지우는 중"
          running={deletingId === deleteTarget.mediaId}
          destructive
          onClose={() => setDeleteTarget(null)}
          onConfirm={() => void handleDelete(deleteTarget)}
        />
      ) : null}

      {renameTarget ? (
        <SingleFieldDialog
          key={renameTarget.mediaId}
          title="이름 바꾸기"
          label="기록 이름"
          placeholder="예: 바다에서"
          initialValue={getUserMediaTitle(renameTarget)}
          saving={savingNameId === renameTarget.mediaId}
          error={renameError}
          onClose={handleCloseRename}
          onSubmit={(nextName) => void handleSaveName(renameTarget, nextName)}
        />
      ) : null}
    </main>
  );
}

/** 기록 카드 — 사진·이름·날짜뿐이고, 누르면 크게 본다. 그리드와 검색 결과가 같이 쓴다. */
/** 검색 조건을 한 줄로 — 사진을 연 조건과 지금 조건이 같은지 견준다. */
function searchKeyOf(query: { title: string; startDate: string; endDate: string }) {
  return JSON.stringify([query.title, query.startDate, query.endDate]);
}

function MediaCard({ item, onOpen }: { item: UserMedia; onOpen: () => void }) {
  return (
    <article
      // 홈의 「최근 기록」 카드가 `/history#media-<id>` 로 들어온다.
      id={`media-${item.mediaId}`}
      className="min-w-0 scroll-mt-24 target:rounded-2xl target:outline-2 target:outline-offset-4 target:outline-(--hc-primary)"
    >
      {/* 카드는 사진·이름·날짜뿐이고, 누르면 크게 본다(2026-11-09, 기록 카드 시안 C안).
          저장·공유·지우기·이름 바꾸기는 보기 화면으로 옮겼다 — 카드마다 버튼 세 개가 줄을
          채워, 기록이 쌓이면 사진보다 버튼이 많았다. */}
      <button type="button" onClick={onOpen} className="flex w-full flex-col gap-2.5 rounded-2xl text-left">
        <MediaThumb item={item} />
        <span className="flex flex-col gap-1">
          <span className="truncate text-[14px] font-bold tracking-tight">{getUserMediaTitle(item)}</span>
          <span className="font-mono text-[11px] tabular-nums text-(--hc-muted)">
            {stripDate(item) ?? "날짜 없음"}
          </span>
        </span>
      </button>
    </article>
  );
}

/**
 * 돋보기를 누르면 제목 자리에 펼쳐지는 검색 칸(2026-12-04 사용자 선택: 돋보기로 여는 검색).
 * 제목 한 칸과 기간 두 칸. 시작일이 종료일보다 늦으면 그 칸을 빨갛게 하고 찾지 않는다.
 */
function SearchBar({
  value,
  onChange,
  startDate,
  endDate,
  rangeReversed,
  onChangeStart,
  onChangeEnd,
  onClose,
}: {
  value: string;
  onChange: (value: string) => void;
  startDate: string;
  endDate: string;
  rangeReversed: boolean;
  onChangeStart: (value: string) => void;
  onChangeEnd: (value: string) => void;
  onClose: () => void;
}) {
  const dateClass = (invalid: boolean) =>
    // .hc-input 의 테두리색이 유틸리티보다 앞서므로 빨강은 !important 로 얹는다.
    `hc-input h-11 min-w-0 flex-1 rounded-xl border px-2 text-[13px] tabular-nums ${
      invalid ? "border-(--hc-danger)! text-(--hc-danger)! shadow-[0_0_0_1px_var(--hc-danger)]!" : ""
    }`;
  return (
    <div className="flex w-full flex-col gap-2 lg:max-w-xl">
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-label="찾기 닫기"
          onClick={onClose}
          className="-ml-3 grid h-11 w-11 shrink-0 place-items-center text-(--hc-text) active:opacity-60"
        >
          <ChevronLeft className="h-6 w-6" />
        </button>
        <input
          type="search"
          autoFocus
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="제목으로 찾기"
          aria-label="제목으로 찾기"
          maxLength={100}
          enterKeyHint="search"
          className="hc-input h-11 min-w-0 flex-1 rounded-xl border px-3 text-[15px]"
        />
      </div>
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-[13px] font-semibold text-(--hc-muted)">기간</span>
        <input
          type="date"
          value={startDate}
          max={endDate || undefined}
          onChange={(event) => onChangeStart(event.target.value)}
          aria-label="시작일"
          aria-invalid={rangeReversed || undefined}
          className={dateClass(rangeReversed)}
        />
        <span className="text-[13px] text-(--hc-muted)">~</span>
        <input
          type="date"
          value={endDate}
          min={startDate || undefined}
          onChange={(event) => onChangeEnd(event.target.value)}
          aria-label="종료일"
          aria-invalid={rangeReversed || undefined}
          className={dateClass(rangeReversed)}
        />
        {startDate || endDate ? (
          <button
            type="button"
            aria-label="기간 지우기"
            onClick={() => {
              onChangeStart("");
              onChangeEnd("");
            }}
            className="grid h-11 w-11 shrink-0 place-items-center text-(--hc-muted) active:opacity-60"
          >
            <X className="h-5 w-5" />
          </button>
        ) : null}
      </div>
    </div>
  );
}

function SearchResults({
  search,
  sentinelRef,
  onOpenPhoto,
}: {
  search: ReturnType<typeof useMediaSearch>;
  sentinelRef: (node: HTMLDivElement | null) => void;
  onOpenPhoto: (item: UserMedia) => void;
}) {
  if (search.loading) {
    return (
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="aspect-3/4 animate-pulse rounded-[18px] bg-(--hc-surface-muted)" />
        ))}
      </div>
    );
  }
  if (search.error) return <LoadFailed message="기록을 찾지 못했어요." onRetry={search.retry} />;
  if (search.items.length === 0) {
    return <p className="py-10 text-center text-[13px] text-(--hc-muted)">찾는 기록이 없어요.</p>;
  }
  return (
    <section className="flex flex-col gap-4" aria-label="검색 결과">
      <div className="flex items-baseline gap-2.5">
        <h2 className="text-[18px] font-extrabold tracking-tight">검색 결과</h2>
        <span className="font-mono text-[12px] tabular-nums text-(--hc-muted)">
          {Math.max(search.total, search.items.length)}컷
        </span>
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-4">
        {search.items.map((item) => (
          <MediaCard key={item.mediaId} item={item} onOpen={() => onOpenPhoto(item)} />
        ))}
      </div>
      {search.hasMore ? (
        <div ref={sentinelRef} className="flex min-h-11 items-center justify-center">
          {search.moreError ? (
            <button
              type="button"
              onClick={search.retryMore}
              className="hc-button-secondary h-11 rounded-full border px-5 text-[13px] font-semibold"
            >
              다시 불러오기
            </button>
          ) : (
            <span className="text-[12px] text-(--hc-muted)">{search.loadingMore ? "더 불러오는 중이에요." : ""}</span>
          )}
        </div>
      ) : null}
    </section>
  );
}

/**
 * 사진 달력(2026-11-09, 달력 시안 A안).
 *
 * 기록이 있는 날은 그날 사진이 칸을 채우고, 빈 날은 숫자만 둔다. 예전에는 빈 날까지 35칸이
 * 모두 테두리 상자라 무거웠고, 기록은 손톱만 한 썸네일이라 무슨 사진인지 보이지 않았다.
 * 기록 있는 날의 숫자는 흰 바탕 위 라임색이라 잘 읽히지도 않았다 — 지금은 사진 위 어두운
 * 그러데이션에 흰 숫자다. 칸을 누르면 그날 사진만 크게 보고(첫 장부터, 2026-12-03), 하루 여러 장이면 「+N」을 붙인다.
 */
function CalendarView({
  monthData,
  onRetryMonth,
  activeMonth,
  onChangeMonth,
  onOpenPhoto,
}: {
  /** 그 달 사진. 받는 중이면 "loading", 실패면 "error", 아직 안 불렀으면 undefined. */
  monthData: UserMedia[] | "loading" | "error" | undefined;
  onRetryMonth: () => void;
  activeMonth: string;
  onChangeMonth: (key: string) => void;
  onOpenPhoto: (item: UserMedia, day: string) => void;
}) {
  /*
    손으로 넘긴다(2026-12-04 「손으로 달력 스와이프 해도 되도록」). 왼쪽으로 밀면 다음 달, 오른쪽으로 밀면 이전 달.
    가로로 충분히(48px) 그리고 세로보다 확실히 많이 움직였을 때만 넘긴다 — 세로 스크롤이나 날짜 칸 누르기와 섞이지 않게.
  */
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const goOlder = () => onChangeMonth(shiftMonth(activeMonth, -1));
  const goNewer = () => {
    if (hasNewer) onChangeMonth(shiftMonth(activeMonth, 1));
  };

  const [year, month] = activeMonth.split("-").map(Number);
  const monthItems = Array.isArray(monthData) ? monthData : [];
  const monthReady = Array.isArray(monthData);

  const byDay = new Map<number, UserMedia[]>();
  for (const item of monthItems) {
    const created = parseServerDateTime(item.createdAt);
    if (!created || Number.isNaN(created.getTime())) continue;
    const { day } = kstParts(created);
    const bucket = byDay.get(day);
    if (bucket) bucket.push(item);
    else byDay.set(day, [item]);
  }

  const firstWeekday = new Date(year, month - 1, 1).getDay();
  const daysInMonth = new Date(year, month, 0).getDate();
  const cells: (number | null)[] = [];
  for (let i = 0; i < firstWeekday; i += 1) cells.push(null);
  for (let d = 1; d <= daysInMonth; d += 1) cells.push(d);

  // 이전 달은 언제나 갈 수 있다. 다음 달은 이번 달까지만.
  const hasNewer = activeMonth < currentMonthKey();

  const now = kstParts(new Date());
  const today = now.year === year && now.month === month ? now.day : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={goOlder}
            className="hc-button-secondary grid h-9 w-9 place-items-center rounded-full border disabled:opacity-40"
            aria-label="이전 달"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <b className="min-w-30 text-center text-[18px] tracking-tight">
            {year}년 {month}월
          </b>
          <button
            type="button"
            disabled={!hasNewer}
            onClick={goNewer}
            className="hc-button-secondary grid h-9 w-9 place-items-center rounded-full border disabled:opacity-40"
            aria-label="다음 달"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        {monthData === "error" ? (
          <button
            type="button"
            onClick={onRetryMonth}
            className="h-11 text-[13px] font-semibold text-(--hc-danger) underline underline-offset-4"
          >
            다시 불러오기
          </button>
        ) : (
          <span className="text-[13px] text-(--hc-muted)">
            {monthReady ? `이번 달 ${monthItems.length}컷` : "불러오는 중"}
          </span>
        )}
      </div>

      <div
        className="grid touch-pan-y grid-cols-7 gap-1.5 sm:gap-2.5"
        onTouchStart={(event) => {
          const touch = event.touches[0];
          swipeStart.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
        }}
        onTouchEnd={(event) => {
          const start = swipeStart.current;
          swipeStart.current = null;
          const touch = event.changedTouches[0];
          if (!start || !touch) return;
          const dx = touch.clientX - start.x;
          const dy = touch.clientY - start.y;
          if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
          if (dx < 0) goNewer();
          else goOlder();
        }}
      >
        {WEEKDAYS.map((label, index) => (
          <div
            key={label}
            className="pb-1 text-center text-[12px] font-bold"
            style={{
              color:
                index === 0
                  ? "#FF6B6B"
                  : index === 6
                    ? "#6BA6FF"
                    : "var(--hc-muted-soft)",
            }}
          >
            {label}
          </div>
        ))}

        {cells.map((day, index) => {
          if (!day) return <span key={index} aria-hidden />;

          const list = byDay.get(day);
          const isToday = day === today;

          if (!list) {
            return (
              <div key={index} className="flex aspect-3/4 justify-center">
                <span
                  aria-current={isToday ? "date" : undefined}
                  className={`mt-1 grid size-7 place-items-center rounded-full text-[13px] font-semibold tabular-nums ${
                    isToday
                      ? "bg-(--hc-text) text-(--hc-surface)"
                      : "text-(--hc-muted)"
                  }`}
                >
                  {day}
                </span>
              </div>
            );
          }

          /*
            목록은 최신이 앞이다. 칸에는 그날 가장 최근 장을 깔고, 누르면 그 장부터 그날 사진만 넘겨 본다 — 그리드와 같이
            다음 장(왼쪽으로 밀기)이 더 오래된 사진이다(2026-12-04 넘기는 방향).
          */
          const first = list[0];
          const cover = getUserMediaPreviewUrl(first);
          const dayParam = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
          return (
            <button
              key={index}
              type="button"
              onClick={() => onOpenPhoto(first, dayParam)}
              aria-label={`${month}월 ${day}일 기록 ${list.length}컷`}
              aria-current={isToday ? "date" : undefined}
              className={`relative aspect-3/4 overflow-hidden rounded-xl bg-(--hc-surface-muted) ${
                isToday ? "ring-2 ring-(--hc-text)" : ""
              }`}
            >
              {cover ? (
                // 네 컷 띠는 위에서부터 채운다 — 가운데로 자르면 두 사진 사이 여백이 칸을 차지한다.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={cover}
                  alt=""
                  loading="lazy"
                  className="absolute inset-0 size-full object-cover object-top"
                />
              ) : null}
              <span
                aria-hidden
                className="absolute inset-0 bg-linear-to-b from-black/45 to-transparent to-45%"
              />
              <span
                aria-hidden
                className="absolute left-1.5 top-1 text-[12px] font-extrabold tabular-nums text-white"
              >
                {day}
              </span>
              {list.length > 1 ? (
                <span
                  aria-hidden
                  className="absolute bottom-1 right-1 rounded-full bg-black/70 px-1.5 text-[10px] font-extrabold leading-4.5 text-white"
                >
                  +{list.length - 1}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
