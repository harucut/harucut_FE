/**
 * 행사 쪽 화면(Studio · 관리자 · 초대 · 도입 문의)이 같이 쓰는 작은 순수 함수. 화면 코드가 없어 어디서든 가져다 쓴다.
 */
import { STUDIO_TIMEZONE } from "@/lib/studio/eventTime";
import type { EventLayout, StudioEvent } from "@/lib/studio/studioApi";

/** 행사가 고를 수 있는 컷 구성. 화면은 늘 이 순서로 보인다. */
export const EVENT_LAYOUTS: EventLayout[] = ["CLASSIC", "WIDE", "GRID", "POLAROID"];

/** 이 수를 넘으면 행사 목록에 이름 찾기를 둔다. 한눈에 훑을 수 있는 목록에는 두지 않는다. */
export const EVENT_SEARCH_MIN = 10;

/** 행사를 고르는 자리마다 이름 옆에 적는 날짜. 같은 이름의 행사를 가린다. */
export function eventDateCopy(event: StudioEvent) {
  if (event.settings.kind === "ALWAYS_ON") return "상시";
  const iso = event.settings.captureStartsAt;
  if (!iso) return "날짜 미정";
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? "날짜 미정"
    : date.toLocaleDateString("ko-KR", { month: "long", day: "numeric", timeZone: STUDIO_TIMEZONE });
}

/**
 * 지금 움직이는 행사가 먼저, 그 안에서는 빠른 날짜가 먼저다. 토요일 예식 여덟 건을 날짜로 찾는다.
 * 끝난 행사는 최근 것이 먼저다 — 어제 끝난 행사의 사진을 찾지, 작년 것을 찾지 않는다. 날짜가 없으면 그 묶음의 끝이다.
 */
export function sortEvents(events: StudioEvent[]) {
  const finished = (event: StudioEvent) => event.status === "CAPTURE_CLOSED" || event.status === "ARCHIVED";
  const when = (event: StudioEvent) => {
    const time = event.settings.captureStartsAt ? new Date(event.settings.captureStartsAt).getTime() : Number.NaN;
    return Number.isNaN(time) ? null : time;
  };
  return [...events].sort((a, b) => {
    if (finished(a) !== finished(b)) return finished(a) ? 1 : -1;
    const [at, bt] = [when(a), when(b)];
    if (at === null || bt === null) return Number(at === null) - Number(bt === null);
    return finished(a) ? bt - at : at - bt;
  });
}

/**
 * 숫자 칸 값 → `min` 이상의 정수. 비었거나 정수가 아니면 undefined.
 * `type="number"` 는 `1e6` 같은 지수 표기도 받으므로 parseInt 가 아니라 Number 로 통째로 읽는다 —
 * parseInt 는 1 로 읽어 백만 원 계약이 1원, 500장 이용권이 5장이 된다(Codex #545 · #546).
 */
export function parseWholeNumber(text: string, min = 0): number | undefined {
  if (!text.trim()) return undefined;
  const n = Number(text);
  return Number.isSafeInteger(n) && n >= min ? n : undefined;
}
