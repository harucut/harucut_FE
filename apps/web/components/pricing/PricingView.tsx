"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, ChevronDown, X } from "lucide-react";
import { AppNav } from "@/components/layout/AppNav";
import { MarketingFooter } from "@/components/layout/MarketingFooter";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { MobileTabBar } from "@/components/layout/MobileTabBar";
import { GuestTrialStartButton } from "@/components/guest/GuestTrialStartButton";
import { PAYMENTS_ENABLED } from "@/constants/company";
import { STORE_PURCHASES_ENABLED } from "@harucut/shared";
import {
  ENTERPRISE_TEASER,
  PLANS,
  PRICING_DOWNGRADE_NOTE,
  PRICING_HEADLINE,
  PRICING_SUBTITLE,
  PRICING_SUBTITLE_AUTHED,
  PRICING_SUBTITLE_STORE,
  toPlanId,
  getPlanDisplayName,
  type Plan,
  type PlanId,
} from "@/constants/plans";
import { PRICING_FAQ } from "@/constants/faq";
import { getSubscriptionUsage } from "@/lib/userApi";
import type { SubscriptionUsage } from "@/lib/api-types";
import { PlanComparisonTable } from "@/components/pricing/PlanComparisonTable";
import { StoreBuyButton, useStorePlusPrice } from "@/components/subscription/StoreSubscriptionActions";

// 비로그인 방문자용 헤더는 랜딩/FAQ와 동일한 MarketingNav로 통일한다.
// 앱 네비(홈·기록·MY)는 보호 라우트로 튕기므로 비회원에겐 노출하지 않는다.

// FAQ는 constants/faq.ts(단일 소스)로 이동 — 요금제는 PRICING_FAQ만, 전체는 /faq.

function PlanCard({
  plan,
  authed,
  current,
  onPurchased,
  storePrice,
}: {
  plan: Plan;
  /** 앱에서 스토어로 팔 때 스토어가 매긴 가격. 있으면 웹 가격표 값 대신 보인다. */
  storePrice?: string | null;
  authed: boolean;
  /** 이 카드가 지금 이용 중인 플랜인지. */
  current: boolean;
  /** 앱에서 구독을 마쳤다 — 현재 플랜을 다시 받는다. */
  onPurchased?: () => void;
}) {
  // 결제가 닫힌 동안에는 살 수 없는 카드를 강조하지 않는다. 시선은 지금 할 수 있는
  // 것(무료 시작)으로 보낸다. 결제가 열리면 원래대로 베이직이 강조된다.
  const hot = PAYMENTS_ENABLED ? plan.hot : plan.id === "basic";
  // 무료 플랜만 지금 시작할 수 있다.
  const isPurchasable = PAYMENTS_ENABLED || plan.id === "basic";
  // 현재 플랜은 "인기" 같은 마케팅 배지보다 "현재 플랜"이 우선이다.
  const badge = current ? "현재 플랜" : plan.badge;

  return (
    <div
      className={`relative flex flex-col rounded-[20px] border p-6 ${
        current
          ? "border-(--hc-primary-line) bg-(--hc-accent-soft-bg) shadow-(--hc-button-shadow) ring-2 ring-(--hc-primary)"
          : hot
            ? "border-(--hc-primary-line) bg-(--hc-accent-soft-bg) shadow-(--hc-button-shadow)"
            : "hc-surface-card"
      }`}
    >
      {badge ? (
        <span className="absolute right-4 top-4 rounded-full bg-(--hc-primary) px-2.5 py-1 text-[11px] font-extrabold text-(--hc-primary-contrast)">
          {badge}
        </span>
      ) : null}

      <span
        className={`text-[15px] font-extrabold tracking-[0.3px] ${
          hot || current
            ? "text-(--hc-primary-strong)"
            : "text-(--hc-text)"
        }`}
      >
        {plan.name}
      </span>

      <div className="mb-0.5 mt-2.5 flex items-baseline gap-1.5">
        {/* 이름이 이미 '무료' 인 카드에 가격까지 '무료' 라고 쓰면 같은 말을 두 번 한다. 숫자 자리에는 숫자. */}
        <span className="text-[28px] font-extrabold leading-none tracking-[-0.6px] text-(--hc-text)">
          {plan.price === "무료" ? "₩0" : (storePrice ?? plan.price)}
        </span>
        <span className="text-[13px] text-(--hc-muted)">{plan.sub}</span>
      </div>

      <div className="my-4 h-px w-full bg-(--hc-border)" />

      <ul className="flex flex-col gap-2.75">
        {plan.feats.map(([label, on, note]) => (
          <li
            key={label}
            className="flex items-start gap-2.5"
          >
            <span
              className={`mt-px grid h-4.5 w-4.5 shrink-0 place-items-center rounded-full ${
                on
                  ? "bg-(--hc-accent-soft-bg)"
                  : "border-[1.5px] border-(--hc-border-strong)"
              }`}
            >
              {on ? (
                <Check className="h-3 w-3 text-(--hc-primary-strong)" strokeWidth={3} />
              ) : (
                <X className="h-2.75 w-2.75 text-(--hc-muted)" />
              )}
            </span>
            {/* 미지원 항목은 opacity로 흐리지 않는다 — 대비가 2.58까지 떨어져 읽기 어려웠다.
                X 아이콘과 muted 색으로 구분하고 명도 대비는 지킨다. */}
            <span
              className={`text-[13px] leading-[1.4] ${
                on ? "text-(--hc-text)" : "text-(--hc-muted)"
              }`}
            >
              {label}
              {note ? (
                <b
                  className={`font-bold ${
                    on ? "text-(--hc-text)" : "text-(--hc-muted)"
                  }`}
                >
                  {" · "}
                  {note}
                </b>
              ) : null}
            </span>
          </li>
        ))}
      </ul>

      {/*
        CTA — 이용 중인 플랜은 누를 곳이 없고, 결제가 닫힌 동안 나머지도 누를 곳이 없다.
        지금 실제로 할 수 있는 것은 비회원이 무료로 가입하는 것 하나뿐이다.
      */}
      {current ? (
        <span className="mt-5 flex h-12.5 w-full items-center justify-center rounded-full border border-(--hc-primary-line) text-[15px] font-extrabold text-(--hc-primary-strong)">
          현재 이용 중
        </span>
      ) : authed && plan.id === "plus" ? (
        /*
          앱 안에서는 스토어로 판다(P4-B, STORE_PURCHASES_ENABLED 가 켜졌을 때). 브라우저면 지금처럼 결제 준비 중이다 —
          스토어 결제를 웹 결제로 우회하지 않는다(R5 12절). 이미 플러스면 위 「현재 이용 중」이 먼저다.
        */
        <StoreBuyButton
          onDone={onPurchased}
          fallback={
            <p className="mt-5 flex h-12.5 items-center justify-center text-[14px] font-semibold text-(--hc-muted)">
              결제 준비 중
            </p>
          }
        />
      ) : !isPurchasable ? (
        /*
          ₩3,900 이 적힌 카드에 "무료로 시작하기" 버튼이 달려 있었다. 누르면 무료 가입으로
          가는 게 맞지만, 가격 옆에 그 문구가 있으면 "베이직을 공짜로 준다"로 읽힌다.
          살 수 없는 동안에는 버튼을 두지 않고 상태만 말한다 — 로그인 여부와 상관없이 같다.
        */
        <p className="mt-5 flex h-12.5 items-center justify-center text-[14px] font-semibold text-(--hc-muted)">
          결제 준비 중
        </p>
      ) : authed ? (
        /*
          이미 계정이 있는 사람에게는 "무료로 시작하기"가 할 말이 아니다. 게다가 결제가
          닫혀 있어 플랜을 바꿀 수도 없다 — 마이페이지로 보내 봐야 거기 있는 요금제 동작은
          이 화면으로 되돌아오는 링크뿐이라 왕복만 한다. 상태만 말한다.
        */
        <p className="mt-5 flex h-12.5 items-center justify-center text-[14px] font-semibold text-(--hc-muted)">
          결제 준비 중
        </p>
      ) : (
        <Link
          href="/signup"
          className={`mt-5 flex h-12.5 w-full items-center justify-center rounded-full text-[15px] font-extrabold transition ${
            hot
              ? "hc-button-primary"
              : "hc-surface-well border text-(--hc-text) hover:border-(--hc-border-strong)"
          }`}
        >
          {plan.id === "basic" ? "무료로 시작하기" : `${plan.name} 시작하기`}
        </Link>
      )}
    </div>
  );
}

export function PricingView({ authed = false }: { authed?: boolean }) {
  const [open, setOpen] = useState(0);
  const [currentPlanId, setCurrentPlanId] = useState<PlanId | null>(null);
  const [usage, setUsage] = useState<SubscriptionUsage | null>(null);
  // 스토어가 매긴 베이직 가격. 앱(iOS)에서 실제로 팔 수 있는 상품을 받았을 때만 값이 있다.
  const storePlusPrice = useStorePlusPrice();
  // 「유료 요금제는 준비 중」·「도입 예정」을 거두는 조건 — 로그인해 구독 버튼이 보이고, 스토어 상품도 받았을 때만.
  // 로그인 전에는 버튼이 없고, 상품을 못 받으면 구매가 store-unavailable 로 끝나므로 예정 안내를 그대로 둔다.
  const storeSelling = authed && storePlusPrice !== null;
  const [usageFailed, setUsageFailed] = useState(false);
  // 앱에서 구독을 마치면 올려 현재 플랜을 다시 받는다.
  const [usageReload, setUsageReload] = useState(0);

  // 현재 플랜은 로그인 상태에서만 조회한다. 비회원까지 호출하면 clientApi가
  // 401 → 재발급 시도까지 태우게 되므로, 서버가 넘겨준 authed로 먼저 걸러낸다.
  // 조회 실패는 현재 한도 영역에 표시하고 예정 가격표는 계속 보여 준다.
  useEffect(() => {
    if (!authed) return;
    let cancelled = false;

    // 읽으러 온 사람을 조회 하나로 약관 창에 막지 않는다. 약관은 구독을 누를 때 묻는다.
    getSubscriptionUsage({ skipTermsGate: true })
      .then((current) => {
        if (!cancelled) {
          setUsage(current);
          setCurrentPlanId(toPlanId(current.planTier));
        }
      })
      .catch(() => { if (!cancelled) setUsageFailed(true); });

    return () => {
      cancelled = true;
    };
  }, [authed, usageReload]);

  // 비회원 전용 FAQ("비회원도 사용할 수 있나요?")는 로그인 후엔 의미가 없다.
  const faqItems = authed
    ? PRICING_FAQ.filter((item) => !item.guestOnly)
    : PRICING_FAQ;

  return (
    <main
      className={`hc-page-app min-h-dvh text-(--hc-text) ${
        authed ? "pb-22.5 lg:pb-0" : "hc-stage-dark pb-10"
      }`}
    >
      {authed ? <AppNav /> : <MarketingNav width="max-w-5xl" />}

      <div className="mx-auto flex w-full max-w-5xl flex-col gap-10 px-7 py-6 sm:py-8 lg:gap-14 lg:py-10">
        {/* 헤더 */}
        <header className="pt-1 lg:pt-0">
          <h1 className="text-[24px] font-extrabold leading-tight tracking-[-0.6px] sm:text-[28px] lg:text-[32px]">
            {PRICING_HEADLINE}
          </h1>
          <p className="mt-3 max-w-120 text-[14px] leading-normal text-(--hc-muted)">
            {storeSelling ? PRICING_SUBTITLE_STORE : authed ? PRICING_SUBTITLE_AUTHED : PRICING_SUBTITLE}
          </p>
        </header>

        {authed ? (
          <section aria-label="현재 프레임 보관 한도" className="hc-surface-card rounded-[20px] border p-6">
            <h2 className="text-base font-bold">현재 내 프레임 보관</h2>
            <p role="status" className="mt-2 text-sm leading-relaxed text-(--hc-muted)">
              {usage
                ? `${getPlanDisplayName(usage.planTier) ?? usage.planTier} · ${usage.frameRetentionUsedCount}개 보관 / ${usage.frameRetentionUnlimited || usage.frameRetentionLimit === -1 || usage.frameRetentionRemainingCount === -1 ? "무제한" : `${usage.frameRetentionLimit}개까지`}`
                : usageFailed ? "현재 한도를 불러오지 못했어요. 마이페이지에서 다시 확인해 주세요." : "현재 한도를 확인하고 있어요."}
            </p>
          </section>
        ) : null}

        {/* 앱에서 구독을 파는 동안에도 남긴다 — 표의 개수·기간은 서버가 아직 적용하지 않은 예정 값이다(docs/backend-contract.md). */}
        {!PAYMENTS_ENABLED ? (
          <div className="flex flex-col gap-2">
            <h2 className="text-lg font-bold">개인 요금제 · 도입 예정 기준</h2>
            <p className="text-sm leading-relaxed text-(--hc-muted)">
              아래 개수와 보관 기간은 예정 기준이에요. 현재 프레임 보관 한도는 {authed ? "위의 계정 조회 결과" : "로그인 후 마이페이지"}에서 확인할 수 있어요.
            </p>
          </div>
        ) : null}

        {/* 개인 플랜 카드 — <md 1열, md+ 2열. 세 번째 선택지는 아래 엔터프라이즈 섹션이다. */}
        <section className="grid items-stretch gap-4 md:grid-cols-2">
          {PLANS.map((plan) => (
            <PlanCard
              key={plan.id}
              plan={plan}
              authed={authed}
              current={(PAYMENTS_ENABLED || STORE_PURCHASES_ENABLED) && currentPlanId === plan.id}
              onPurchased={() => setUsageReload((n) => n + 1)}
              storePrice={plan.id === "plus" && authed ? storePlusPrice : null}
            />
          ))}
        </section>

        {/*
          쿠폰으로 프로를 받은 사용자가 있다. 프로는 더 이상 팔지 않아 카드가 없는데,
          그러면 이 사람만 어느 카드에도 "현재 플랜" 배지가 안 붙어 자기 등급이 사라진 것처럼
          보인다. 카드를 되살리는 대신 한 줄로 말해 준다.
        */}
        {PAYMENTS_ENABLED && currentPlanId === "pro" ? (
          <p className="-mt-6 text-[13px] leading-[1.6] text-(--hc-muted)">
            지금 <b className="font-bold text-(--hc-text)">프로</b> 를 이용
            중이에요. 새로 가입할 수는 없는 플랜이지만, 쓰던 혜택(커스텀 프레임 무제한·보관
            기간 무제한)은 그대로예요.
          </p>
        ) : null}

        {/*
          Enterprise — 팬미팅·행사용 QR 촬영.
          예전에는 점선 테두리 + "추후" 배지 + 고스트 버튼이라, 지금 살 수 있는 유일한
          B2B 상품이 화면에서 가장 약하게 그려져 있었다. 개인 요금제가 결제 대기인 지금
          이게 실제로 파는 물건이므로, 그에 맞는 무게로 보여준다.
        */}
        <section className="flex flex-col gap-4 rounded-[20px] border border-(--hc-accent-soft-border) bg-(--hc-accent-soft-bg) p-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[16px] font-extrabold tracking-[0.3px] text-(--hc-text)">
                {ENTERPRISE_TEASER.name}
              </span>
              {/* 배경은 --hc-primary. -accent-soft-text(#0b6b30) 위에 -primary-contrast 를
                  올리면 라이트에서 2.84:1 로 떨어진다(실측). */}
              <span className="rounded-full bg-(--hc-primary) px-2 py-0.5 text-[11px] font-bold text-(--hc-primary-contrast)">
                {ENTERPRISE_TEASER.badge}
              </span>
            </div>
            <p className="max-w-130 text-[13px] leading-[1.7] text-(--hc-text)">
              {ENTERPRISE_TEASER.desc}
            </p>
          </div>
          <Link
            href={ENTERPRISE_TEASER.href}
            // 한 화면에 초록은 하나. 이 카드가 있는 화면엔 이미 요금제 CTA 가 초록이라
            // 여기서는 한 단 낮춘다(DESIGN.md: 강조는 한 화면에 하나).
            className="hc-button-secondary flex h-12 shrink-0 items-center justify-center rounded-full border px-7 text-[15px] font-semibold"
          >
            {ENTERPRISE_TEASER.cta}
          </Link>
        </section>

        {/* 전체 스펙 비교 — 기능(행) × 플랜(열) 매트릭스 */}
        <section className="flex flex-col gap-4">
          <h2 className="text-[20px] font-extrabold tracking-tight lg:text-[22px]">
            {PAYMENTS_ENABLED ? "전체 스펙 비교" : "예정 요금제 비교"}
          </h2>
          <PlanComparisonTable currentPlanId={PAYMENTS_ENABLED || STORE_PURCHASES_ENABLED ? currentPlanId : null} plusPrice={authed ? storePlusPrice : null} />
          <p className="text-[11px] leading-[1.6] text-(--hc-muted)">
            {PRICING_DOWNGRADE_NOTE}
          </p>
        </section>

        {/*
          FAQ — 가운데에 세우고, 질문 줄 오른쪽 끝의 화살표로 접었다 편다(2026-11-14).
          예전에는 「+」 동그라미가 45도 돌아 「×」가 됐다 — 닫기처럼 보여 펼친 것인지 알기 어려웠다.
        */}
        <section className="mx-auto flex w-full max-w-2xl flex-col gap-4">
          <h2 className="text-center text-[20px] font-extrabold tracking-tight lg:text-[22px]">
            자주 묻는 질문
          </h2>
          <div className="flex flex-col">
            {faqItems.map((item, i) => {
              const on = open === i;
              const answerId = `pricing-faq-${i}`;
              return (
                <div
                  key={item.q}
                  className="border-t border-(--hc-border)"
                >
                  <button
                    type="button"
                    onClick={() => setOpen(on ? -1 : i)}
                    aria-expanded={on}
                    aria-controls={answerId}
                    className="flex w-full items-center justify-between gap-4 py-4 text-left"
                  >
                    <span className="text-[15px] font-bold tracking-tight text-(--hc-text)">
                      {item.q}
                    </span>
                    <ChevronDown
                      aria-hidden
                      className={`h-5 w-5 shrink-0 text-(--hc-muted) transition-transform ${on ? "rotate-180" : ""}`}
                    />
                  </button>
                  <p id={answerId} hidden={!on} className="mb-4 text-[14px] leading-[1.65] text-(--hc-muted)">
                    {storeSelling && item.storeA ? item.storeA : item.a}
                  </p>
                </div>
              );
            })}
            <div className="border-t border-(--hc-border)" />
          </div>
        </section>

        {/* 하단 CTA — 가입 유도라서 로그인 상태에서는 통째로 감춘다. */}
        {authed ? null : (
          <section className="flex flex-col items-center gap-4 rounded-[20px] border border-(--hc-border) bg-(--hc-surface) px-6 py-10 text-center">
            <h2 className="text-[22px] font-extrabold tracking-tight lg:text-[24px]">
              비회원도 촬영은 무료예요
            </h2>
            <p className="max-w-105 text-[14px] leading-[1.6] text-(--hc-muted)">
              가입 없이 사진을 만들고 기기에 내려받을 수 있어요. 계정 보관이 필요하면 로그인해 주세요.
            </p>
            {/* 이 절은 비회원 촬영 이야기다. 위 카드의 '무료로 시작하기'(가입)와 의도가 다르므로 문구도 다르다. */}
            <GuestTrialStartButton className="hc-button-primary mt-1 inline-flex h-12 items-center justify-center rounded-full px-7 text-[15px] font-extrabold" />
          </section>
        )}
      </div>

      {/* 푸터 — 랜딩/FAQ와 공통(전자상거래법 표시사항 포함) */}
      <MarketingFooter width="max-w-5xl" />

      {authed ? <MobileTabBar publicShoot /> : null}
    </main>
  );
}
