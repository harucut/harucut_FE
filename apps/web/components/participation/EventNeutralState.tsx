"use client";

import { Sentences } from "@/components/ui/Sentences";

/**
 * 행사 경로의 없는 주소·오류 화면. 행사 정보를 받기 전이라 중립 색이고, 하루컷 이름과 홈 링크를 두지 않는다(기획 R5 18절).
 */
export function EventNeutralState({
  title,
  message,
  actionLabel,
  onAction,
}: {
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <main className="ev-surface flex min-h-dvh flex-col items-center justify-center px-6">
      <div role="alert" className="flex w-full max-w-md flex-col gap-3">
        <h1 className="break-keep text-[24px] font-extrabold leading-tight tracking-[-0.02em]">{title}</h1>
        <p className="break-keep text-[16px] leading-relaxed text-(--ev-muted)"><Sentences text={message} /></p>
        {actionLabel && onAction ? (
          <button
            type="button"
            onClick={onAction}
            className="mt-2 h-14 rounded-full bg-(--ev-accent) text-[16px] font-extrabold text-(--ev-accent-contrast)"
          >
            {actionLabel}
          </button>
        ) : null}
      </div>
    </main>
  );
}

/** 행사 경로(`/e/<slug>` · `/r` · `/booth`)의 `error.tsx` 가 같이 쓰는 오류 화면. 라우트 파일은 이것을 내보내기만 한다. */
export function EventRouteError({ reset }: { error: Error; reset: () => void }) {
  return (
    <EventNeutralState
      title="화면을 불러오지 못했어요"
      message="잠시 후 다시 시도해 주세요. 계속되면 행사 담당자에게 알려 주세요."
      actionLabel="다시 시도"
      onAction={reset}
    />
  );
}
