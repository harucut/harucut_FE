"use client";

import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { getUserFacingApiErrorMessage } from "@/lib/apiError";
import { copyText } from "@/lib/share";
import { Sentences } from "@/components/ui/Sentences";

/**
 * 행사 쪽 화면(Studio · 관리자)이 화면마다 손으로 되풀이하던 것 — 「마운트 때 불러오기」, 「한 번에 하나만 실행」,
 * 성공/실패 알림 한 줄, 「못 불러왔어요 + 다시 시도」.
 *
 * 화면이 그리는 것을 바꾸지 않는다: 여기 부품은 묶기 전 화면의 DOM·클래스·문구를 그대로 낸다. 다시 시도가 없던
 * 화면에 다시 시도를 더하거나 무채색 알림을 빨갛게 바꾸는 일은 화면 결정이라 여기서 하지 않는다.
 */

/**
 * 마운트할 때(그리고 `fetcher` 가 바뀔 때) 한 번 받아 온다. `fetcher` 는 `useCallback` 으로 고정해 넘긴다.
 * 실패해도 받아 둔 `data` 는 지우지 않는다. 늦은 응답은 가리지 않는다 — 가려야 하는 화면은 이 훅을 쓰지 않는다.
 */
export function useLoad<T>(
  fetcher: () => Promise<T>,
  fallback: string,
  toMessage: (cause: unknown, fallback: string) => string = getUserFacingApiErrorMessage,
): {
  data: T | null;
  setData: Dispatch<SetStateAction<T | null>>;
  error: string | null;
  load: () => Promise<void>;
} {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await fetcher());
      setError(null);
    } catch (cause) {
      setError(toMessage(cause, fallback));
    }
  }, [fetcher, fallback, toMessage]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 마운트 시 1회 원격 조회
    void load();
  }, [load]);

  return { data, setData, error, load };
}

/**
 * 한 번에 하나만 실행한다. `busy` 는 지금 도는 일의 키(없으면 null), 실패하면 `notice` 에 사용자 문구를 넣는다.
 * 성공 문구는 호출부가 `setNotice` 로 넣는다.
 */
export function useBusyRun() {
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const run = async (key: string, task: () => Promise<void>, fallback: string) => {
    setBusy(key);
    setNotice(null);
    try {
      await task();
    } catch (cause) {
      setNotice(getUserFacingApiErrorMessage(cause, fallback));
    } finally {
      setBusy(null);
    }
  };

  return { busy, notice, setNotice, run };
}

export type KindNoticeValue = { kind: "ok" | "error"; text: string };

/** 성공은 `role="status"`, 실패는 `role="alert"` 빨강 — 한 줄 알림. */
export function KindNotice({ notice }: { notice: KindNoticeValue }) {
  return (
    <p
      role={notice.kind === "error" ? "alert" : "status"}
      className={notice.kind === "error" ? "text-[13px] text-(--hc-danger)" : "text-[13px]"}
    >
      {notice.text}
    </p>
  );
}

/**
 * 「못 불러왔어요」 문장과 다시 받는 버튼. `compact` 는 설정 칸 안에 들어가는 작은 꼴(13px · 「다시 불러오기」)이다.
 */
export function LoadErrorRetry({
  message,
  onRetry,
  compact = false,
}: {
  message: string;
  onRetry: () => void;
  compact?: boolean;
}) {
  return (
    <div className={compact ? "flex flex-col gap-2" : "flex flex-col items-start gap-3"}>
      <p role="alert" className={compact ? "text-[13px] text-(--hc-danger)" : "text-[14px] text-(--hc-danger)"}>
        <Sentences text={message} />
      </p>
      <button
        type="button"
        onClick={onRetry}
        className={
          compact
            ? "hc-button-secondary h-11 self-start rounded-full px-4 text-[13px] font-semibold"
            : "hc-button-secondary h-11 rounded-full px-4 text-[13px] font-semibold"
        }
      >
        {compact ? "다시 불러오기" : "다시 시도"}
      </button>
    </div>
  );
}

/**
 * 방금 만든 초대 링크. 원문은 이 자리에서 한 번만 보인다 — 복사해서 직접 전한다.
 * 복사 결과 문구는 `onNotice` 로 알린다(화면의 알림 줄에 뜬다).
 */
export function IssuedInviteLink({
  link,
  hint,
  onNotice,
}: {
  link: string;
  hint: string;
  onNotice: (text: string) => void;
}) {
  return (
    <div className="hc-surface-well flex flex-col gap-2 rounded-2xl p-3 text-[13px]">
      <p>
        <Sentences text={hint} />
      </p>
      <p className="break-all font-mono text-[12px]">{link}</p>
      <button
        type="button"
        onClick={async () => {
          try {
            await copyText(link);
            onNotice("링크를 복사했어요. 초대할 분께 직접 보내 주세요.");
          } catch {
            onNotice("복사하지 못했어요. 링크를 길게 눌러 복사해 주세요.");
          }
        }}
        className="hc-button-primary h-11 self-start rounded-full px-4 text-[13px] font-semibold"
      >
        링크 복사
      </button>
    </div>
  );
}
