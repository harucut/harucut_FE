import type { ReactNode } from "react";

/** 도는 고리. 색은 글자색을 따른다. */
export function Spinner({ className = "size-4 border-2" }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={`inline-block shrink-0 animate-spin rounded-full border-current border-r-transparent ${className}`}
    />
  );
}

/** 눌러서 기다리는 단추의 글자 — 고리와 「저장 중」. 단추는 부르는 쪽이 함께 잠근다. */
export function Busy({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap">
      <Spinner />
      {children}
    </span>
  );
}
