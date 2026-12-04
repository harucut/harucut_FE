"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { AppNav } from "@/components/layout/AppNav";
import { MobileTabBar } from "@/components/layout/MobileTabBar";
import { PageHeader } from "@/components/layout/PageHeader";
import { TermsConsentPanel } from "@/components/terms/TermsConsentPanel";

/*
  약관 및 정책(2026-12-04). 마이페이지 맨 아래 한 줄이 여기로 온다.

  두 전문(이용약관·개인정보처리방침)은 링크로 열고, 거둘 수 있는 선택 약관(마케팅 수신 동의)만 스위치로 둔다.
  필수 약관은 철회할 수 없어 스위치가 없다 — 잠긴 스위치를 보여 주지 않는다. 정보통신망법 §50 은 수신 동의를
  언제든 쉽게 거둘 수 있게 하라고 하므로 스위치는 이 페이지에서 한 번에 닿아야 한다.
*/
const POLICY_LINKS = [
  { href: "/terms", label: "서비스 이용약관" },
  { href: "/privacy", label: "개인정보처리방침" },
] as const;

export default function PoliciesPage() {
  return (
    <main className="hc-page-app min-h-dvh pb-[calc(90px+env(safe-area-inset-bottom))] text-(--hc-text) lg:pb-0">
      <AppNav />
      <div className="mx-auto flex w-full max-w-170 flex-col gap-5 px-4 py-5 sm:py-6 lg:py-8">
        <PageHeader title="약관 및 정책" backHref="/mypage" backLabel="마이페이지로" />

        <nav aria-label="약관 전문" className="hc-surface-card overflow-hidden rounded-[20px] border">
          {POLICY_LINKS.map(({ href, label }, index) => (
            <Link
              key={href}
              href={href}
              className={`flex min-h-14 items-center gap-3.5 px-5 py-3.5 transition hover:bg-(--hc-surface-soft) ${
                index > 0 ? "border-t border-(--hc-border-subtle)" : ""
              }`}
            >
              <span className="min-w-0 flex-1 text-[15px] font-bold">{label}</span>
              <ChevronRight aria-hidden className="h-4.5 w-4.5 shrink-0 text-(--hc-muted)" />
            </Link>
          ))}
        </nav>

        <TermsConsentPanel />
      </div>
      <MobileTabBar />
    </main>
  );
}
