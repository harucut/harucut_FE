import Link from "next/link";
import { ChevronRight } from "lucide-react";

/** 법무 화면(app/terms, app/privacy)을 여는 두 줄. */
const POLICY_LINKS = [
  { href: "/terms", label: "서비스 이용약관" },
  { href: "/privacy", label: "개인정보처리방침" },
] as const;

/**
 * 약관 전문 두 줄 카드. 「약관 및 정책」 페이지와, 이용이 제한된 계정의 마이페이지가 같이 쓴다 —
 * 제한된 계정은 API 가 막혀 그 페이지의 동의 스위치를 못 읽으므로 전문 두 줄을 바로 둔다.
 */
export function PolicyLinks({ label }: { /** nav 의 이름. 놓이는 화면마다 다르다. */ label: string }) {
  return (
    <nav aria-label={label} className="hc-surface-card overflow-hidden rounded-[20px] border">
      {POLICY_LINKS.map(({ href, label: linkLabel }, index) => (
        <Link
          key={href}
          href={href}
          className={`flex min-h-14 items-center gap-3.5 px-5 py-3.5 transition hover:bg-(--hc-surface-soft) ${
            index > 0 ? "border-t border-(--hc-border-subtle)" : ""
          }`}
        >
          <span className="min-w-0 flex-1 text-[15px] font-bold">{linkLabel}</span>
          <ChevronRight aria-hidden className="h-4.5 w-4.5 shrink-0 text-(--hc-muted)" />
        </Link>
      ))}
    </nav>
  );
}
