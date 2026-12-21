"use client";

import { AppNav } from "@/components/layout/AppNav";
import { MobileTabBar } from "@/components/layout/MobileTabBar";
import { PageHeader } from "@/components/layout/PageHeader";
import { PolicyLinks } from "@/components/mypage/PolicyLinks";
import { TermsConsentPanel } from "@/components/terms/TermsConsentPanel";

/*
  약관 및 정책(2026-12-04). 마이페이지 맨 아래 한 줄이 여기로 온다.

  두 전문(이용약관·개인정보처리방침)은 링크로 열고, 거둘 수 있는 선택 약관(마케팅 수신 동의)만 스위치로 둔다.
  필수 약관은 철회할 수 없어 스위치가 없다 — 잠긴 스위치를 보여 주지 않는다. 정보통신망법 §50 은 수신 동의를
  언제든 쉽게 거둘 수 있게 하라고 하므로 스위치는 이 페이지에서 한 번에 닿아야 한다.
*/

export default function PoliciesPage() {
  return (
    <main className="hc-page-app min-h-dvh pb-[calc(90px+env(safe-area-inset-bottom))] text-(--hc-text) lg:pb-0">
      <AppNav />
      <div className="mx-auto flex w-full max-w-170 flex-col gap-5 px-4 py-5 sm:py-6 lg:py-8">
        <PageHeader title="약관 및 정책" backHref="/mypage" backLabel="마이페이지로" />

        <PolicyLinks label="약관 전문" />

        <TermsConsentPanel />
      </div>
      <MobileTabBar />
    </main>
  );
}
