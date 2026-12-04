"use client";

import { clientApi } from "@/lib/clientApi";
import type { ApiEnvelope, UserMedia } from "@/lib/api-types";
import { requireData } from "@/lib/apiEnvelope";

/**
 * 운영 미디어의 오프셋 없는 createdAt은 KST다(2026-10-18 실제 생성 시각 대조).
 * 이 API 경계에서만 보정한다. 다른 API의 과거 UTC 계약과 명시된 Z/+09:00는 유지한다.
 */
function normalizeMedia(item: UserMedia): UserMedia {
  const value = item.createdAt?.trim();
  return value && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(value)
    ? { ...item, createdAt: `${value}+09:00` }
    : item;
}

/**
 * 최근 것 몇 장만. **한 페이지만 부른다.**
 *
 * 홈은 최근 4장만 보여주는데 예전에는 `listMyMedia()` 로 보관함 전체를 순차로 긁었다
 * (100건씩 최대 100페이지). 이번 달/이번 주 개수를 프론트가 세느라 그랬는데, 그 숫자를
 * 걷어내면서 전체를 받을 이유도 없어졌다. 기록이 늘수록 첫 화면이 느려지던 자리다.
 */
export async function listRecentMedia(limit = 4) {
  const params = new URLSearchParams();
  params.set("page", "0");
  params.set("size", String(Math.max(1, limit)));
  const res = await clientApi.get<
    ApiEnvelope<{ content?: UserMedia[] } | UserMedia[]>
  >(`/api/client/user/media?${params.toString()}`);
  const data = res.data.data;
  const list = Array.isArray(data) ? data : (data?.content ?? []);
  return list.slice(0, limit).map(normalizeMedia);
}

/**
 * 기록 한 페이지. 최신순(서버 고정), page 는 0부터.
 *
 * 기록 화면은 이걸로 조금씩 받는다(2026-12-04 「기록 그리드를 나눠 받기」). 예전에는 `listMyMedia()` 로
 * 보관함 전체를 받은 뒤에야 첫 장을 그렸다. `total` 은 서버의 totalElements — 다 받았는지는 받은 장수와 비교한다
 * (지운 뒤에도 맞게, 페이지 번호가 아니라 장수로 본다).
 */
/**
 * 목록 조건(BE #89 month, #91 title·startDate·endDate). 모두 AND 다.
 * - title: 이름 부분 일치(대소문자 무시). 빈 값은 조건 없음
 * - startDate·endDate: YYYY-MM-DD, 한국 날짜, 양 끝 포함. 시작이 끝보다 늦으면 서버가 400 GEN-002
 */
export type MediaListFilter = {
  month?: string;
  title?: string;
  startDate?: string;
  endDate?: string;
};

export async function listMyMediaPage(page: number, size: number, filter?: string | MediaListFilter) {
  const params = new URLSearchParams({ page: String(page), size: String(size) });
  const { month, title, startDate, endDate } = typeof filter === "string" ? { month: filter } : (filter ?? {});
  if (month) params.set("month", month);
  if (title?.trim()) params.set("title", title.trim());
  if (startDate) params.set("startDate", startDate);
  if (endDate) params.set("endDate", endDate);
  const res = await clientApi.get<
    ApiEnvelope<{ content?: UserMedia[]; totalElements?: number } | UserMedia[] | null>
  >(`/api/client/user/media?${params.toString()}`);
  const data = res.data.data;
  if (Array.isArray(data)) return { items: data.map(normalizeMedia), total: data.length };
  const items = (data?.content ?? []).map(normalizeMedia);
  return { items, total: data?.totalElements ?? page * size + items.length };
}

/**
 * 한 달(YYYY-MM, KST) 사진 전부. 기록 달력이 넘긴 달마다 부른다(BE `month` 필터, 2026-12-04).
 *
 * `month` 를 모르는 서버(이 필터가 운영에 들어가기 전)는 파라미터를 무시하고 전체를 준다 — 그래도 끝까지
 * 받고 그 달 것만 고르므로 답은 같고, 느릴 뿐이다.
 */
export async function listMyMediaOfMonth(month: string) {
  const out: UserMedia[] = [];
  for (let page = 0; page < 100; page += 1) {
    const result = await listMyMediaPage(page, 100, month);
    out.push(...result.items);
    if (result.items.length === 0 || out.length >= result.total) break;
  }
  return out.filter((item) => {
    const date = new Date(item.createdAt ?? "");
    if (Number.isNaN(date.getTime())) return false;
    const kst = new Date(date.getTime() + 9 * 3_600_000);
    return `${kst.getUTCFullYear()}-${String(kst.getUTCMonth() + 1).padStart(2, "0")}` === month;
  });
}

export async function listMyMedia() {
  // 백엔드 GET /api/auth/user/media는 page(0부터)/size(기본 10) 기반 페이지네이션이라
  // 모든 페이지를 순회해 전체 미디어를 모은다. (이전엔 첫 페이지 10개 외 항목이 누락됐다)
  // data는 페이지네이션 객체({ content, totalPages, number })이거나(현행) 배열일 수 있어
  // 양쪽을 모두 방어한다. (이전엔 객체를 그대로 반환해 [...] 시 크래시)
  // 미디어는 사진 전용이라 type 필터는 두지 않는다.
  const out: UserMedia[] = [];
  let page = 0;
  for (let guard = 0; guard < 100; guard += 1) {
    const params = new URLSearchParams();
    params.set("page", String(page));
    params.set("size", "100");
    const res = await clientApi.get<
      ApiEnvelope<
        | { content?: UserMedia[]; totalPages?: number; number?: number }
        | UserMedia[]
        | null
      >
    >(`/api/client/user/media?${params.toString()}`);
    const data = res.data.data;
    if (Array.isArray(data)) return data.map(normalizeMedia);
    out.push(...(data?.content ?? []).map(normalizeMedia));
    const current = data?.number ?? page;
    const totalPages = data?.totalPages ?? current + 1;
    if (current + 1 >= totalPages) break;
    page = current + 1;
  }
  return out;
}

/**
 * 방금 만들어진 미디어 한 건을 찾는다.
 *
 * 단건 조회 엔드포인트가 없어서 목록에서 고른다. 합성 결과는 항상 최신이라
 * 첫 페이지에 들어온다. 못 찾으면 null — 호출부가 download-url 로 폴백한다.
 */
export async function findMyMedia(mediaId: number) {
  const params = new URLSearchParams({ page: "0", size: "50" });
  const res = await clientApi.get<
    ApiEnvelope<{ content?: UserMedia[] } | UserMedia[] | null>
  >(`/api/client/user/media?${params.toString()}`);

  const data = res.data.data;
  const list = Array.isArray(data) ? data : (data?.content ?? []);
  const media = list.find((item) => item.mediaId === mediaId);
  return media ? normalizeMedia(media) : null;
}

export async function getMediaDownloadUrl(mediaId: number) {
  const res = await clientApi.get<ApiEnvelope<string>>(
    `/api/client/user/media/${mediaId}/download-url`,
  );
  return requireData(res.data, "다운로드 주소");
}

/**
 * 사진 공유 링크의 토큰(2026-11-16). 같은 사진이면 같은 토큰이다(백엔드가 멱등으로 준다) — 먼저 올린 글의 링크가 살아
 * 있고, 다시 복사해도 같은 주소다. 받는 사람은 `/s/<토큰>` 에서 사진만 본다(lib/mediaShareLink.ts).
 * 남의·없는 사진은 404 GEN-031, 보관 기간이 지난 사진은 403 SUBS-002 다 — 화면 문구는 공유 창이 고른다.
 */
export async function createMediaShareLink(mediaId: number) {
  const res = await clientApi.post<ApiEnvelope<{ token?: string | null }>>(
    `/api/client/user/media/${mediaId}/share-link`,
  );
  const token = requireData(res.data, "공유 링크").token?.trim();
  if (!token) throw new Error("공유 링크를 받지 못했어요.");
  return token;
}

export async function updateMediaDisplayName(mediaId: number, displayName: string) {
  const res = await clientApi.patch<ApiEnvelope<UserMedia>>(
    `/api/client/user/media/${mediaId}/display-name`,
    { displayName },
  );
  return normalizeMedia(requireData(res.data, "이름을 바꾼 사진"));
}

/**
 * 되돌릴 수 없는 DELETE 에 거는 **종료 상한**.
 *
 * `clientApi` 에는 기본 타임아웃이 없고 fetch 도 스스로 끝나지 않는다. 회선이 응답 없이
 * 멈추면 이 프라미스가 영영 안 끝나는데, 확인 다이얼로그는 실행 중에 취소·배경·Escape 를
 * 전부 막으므로(components/ui/ConfirmDialog.tsx) 그대로 두면 가드가 영구화된다 —
 * 사용자는 새로고침 말고 빠져나갈 길이 없다.
 *
 * 30초의 근거는 응답 시간이 아니다. DELETE 실측치는 재 보지 않았다. 이 저장소가 이미
 * 같은 이유로 걸어 둔 상한과 맞춘 것이다 — `ASSET_QUEUE_WAIT_LIMIT_MS`(30초,
 * lib/themeEditorStore.ts)는 "안 끝나면 저장 모달을 닫을 방법이 없다"를 막는 값이고,
 * 여기도 같은 모양의 문제다. 합성 폴링 상한(90초, lib/composeApi.ts)은 Lambda 콜드스타트를
 * 포함해 오래 도는 작업의 값이라 한 번 왕복하는 DELETE 에는 길다.
 *
 * 상한을 `clientApi` 기본값으로 올리지 않는다 — 그러면 성격이 제각각인 모든 요청의
 * 상한을 숫자 하나로 정하게 되고, 그러려면 전부를 재 봐야 한다. 지금 사용자가 갇히는
 * 자리는 되돌릴 수 없는 DELETE 둘뿐이라 거기에만 건다(짝: lib/remoteFrameApi.ts).
 */
const DELETE_DEADLINE_MS = 30_000;

/**
 * 상한을 넘겨 **우리가** 끊은 삭제.
 *
 * 사용자가 끊은 것(AbortError)과 구별하려고 이름을 새로 붙인다 — clientApi 는 취소를
 * 실패로 바꾸지 않고 그대로 올리고(isAbortError), 그 규약은 그대로 둔다.
 *
 * 호출부는 `instanceof` 가 아니라 **`name`** 으로 본다. 이 모듈을 통째로 목으로 갈아
 * 끼우는 테스트에서는 import 한 클래스가 undefined 가 되어 instanceof 자체가 터진다
 * (clientApi 가 AbortError 를 name 으로 보는 것과 같은 결의 다른 이유).
 * **이름을 바꾸면 호출부도 같은 커밋에서 고친다** — app/history/page.tsx.
 */
export class MediaDeleteTimeoutError extends Error {
  constructor() {
    super("사진 삭제가 상한 시간 안에 끝나지 않았다");
    this.name = "MediaDeleteTimeoutError";
  }
}

/**
 * 사진 삭제.
 *
 * 404(GEN-031)는 "없는 사진"과 "남의 사진"을 구분하지 않는다. 화면에서도 구분하지 말 것 —
 * 남의 것을 지우려 한 사람에게 "그건 존재한다"고 알려 주는 셈이 된다.
 *
 * 상한을 걸어도 남는 구멍 둘. 숨기지 말고 화면 문구에 반영한다.
 *  - **서버는 이미 지웠는데 응답만 못 받은 경우를 구별할 수 없다.** 끊긴 쪽에서는 요청이
 *    어디까지 갔는지 알 방법이 없다. 그래서 호출부 문구는 "지우지 못했어요"가 아니라
 *    "결과를 확인하지 못했어요"여야 한다.
 *  - **401 재발급 왕복에도 상한이 닿는다.** `clientApi` 가 이 signal 을 재발급을 기다리는
 *    쪽에 걸어(`Promise.race`), 끊기면 「재발급 못 했다」로 접고 원요청의 401 을 올린다.
 *    재발급 왕복 자체에도 같은 30초 상한이 있어(`REISSUE_DEADLINE_MS`) 아무도 안 기다리게
 *    된 뒤에도 매달려 있지 않는다. 한때 그 signal 이 안 닿아 다이얼로그가 갇혔는데,
 *    지금은 두 자리 다 닫혀 있다 — 되돌리지 않는다.
 */
export async function deleteMedia(mediaId: number) {
  const controller = new AbortController();
  let deadlineHit = false;
  const timer = setTimeout(() => {
    deadlineHit = true;
    controller.abort();
  }, DELETE_DEADLINE_MS);

  try {
    await clientApi.delete<ApiEnvelope<null>>(
      `/api/client/user/media/${mediaId}`,
      { signal: controller.signal },
    );
  } catch (error) {
    // 우리가 끊었을 때만 이름을 바꾼다. 상한이 지났으면 무슨 오류가 왔든 사용자가 기다린
    // 시간은 이미 상한을 넘겼고, 결과를 모르는 것도 같다 — 오류 모양을 더 따지지 않는다.
    if (deadlineHit) throw new MediaDeleteTimeoutError();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
