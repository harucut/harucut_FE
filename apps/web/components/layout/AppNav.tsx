"use client";

import { useEffect } from "react";
import { PRICING_VISIBLE } from "@/constants/company";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BrandMark } from "@/components/layout/BrandMark";
import { isPathActive } from "@/lib/isPathActive";
import { resumeUnfinishedPurchases } from "@/lib/storePurchase";
import { syncPushDevice } from "@/lib/pushDevices";
import { AccountLink } from "@/components/layout/AccountLink";

const NAV_LINKS: { href: string; label: string }[] = [
  { href: "/home", label: "홈" },
  { href: "/history", label: "기록" },
  { href: "/theme", label: "프레임" },
  ...(PRICING_VISIBLE ? [{ href: "/pricing", label: "요금제" }] : []),
];

// 데스크톱(≥ lg) 전용 상단 네비게이션 (handoff app AppNav).
// 모바일(< lg)에서는 숨기고 하단 MobileTabBar가 네비게이션을 담당한다.
//
// 촬영 CTA는 여기 두지 않는다. 데스크톱 상단은 네비게이션 자리이고, 촬영 진입은 홈의
// 큰 카드가 맡는다. 모바일은 그대로 하단 탭바 가운데 FAB가 담당한다 — 이 컴포넌트는
// lg 미만에서 아예 렌더되지 않으므로 여기 변경은 모바일에 닿지 않는다.
export function AppNav() {
  // 로그인한 화면에서만 그려지므로 여기서 마치지 못한 스토어 거래를 이어서 마친다(앱 결제를 열었을 때만 동작).
  // 서버 푸시 기기 등록도 여기서 맞춘다(앱 셸·알림 권한이 있을 때만).
  useEffect(() => {
    void resumeUnfinishedPurchases();
    void syncPushDevice();
  }, []);
  const pathname = usePathname();
  const isActive = (href: string) => isPathActive(pathname, href);
  /*
    개인 화면과 행사 운영은 서로 섞지 않는다(2026-11-14). 행사 운영·플랫폼 관리 화면에서는 기록·요금제를 내밀지 않고
    로고도 그 화면의 첫 화면으로 간다. 개인 화면의 메뉴에는 행사 운영을 두지 않는다 — 행사를 맡은 계정도
    개인 화면은 그대로이고, 행사 운영으로 가는 길은 MY 의 「행사 운영」 하나다. 돌아오는 길은 오른쪽 사람 아이콘이다.
  */
  const workSurface = isActive("/studio") ? { href: "/studio", label: "행사 운영" } : isActive("/admin") ? { href: "/admin", label: "운영 관리" } : null;
  const links = workSurface ? [workSurface] : NAV_LINKS;

  return (
    <header className="sticky top-0 z-40 hidden border-b border-(--hc-border) bg-(--hc-surface-soft) backdrop-blur-xl lg:block">
      <div className={`mx-auto flex h-17 w-full items-center gap-9 ${workSurface ? "max-w-350 px-4" : "max-w-5xl px-7"}`}>
        <BrandMark href={workSurface?.href ?? "/home"} label={workSurface ? `하루컷 ${workSurface.label}` : undefined} />

        <nav className="flex gap-2">
          {links.map(({ href, label }) => {
            const active = isActive(href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                /*
                  현재 위치는 바탕이 아니라 글자가 말한다.
                  알약 바탕(--hc-surface-highlight)이 헤더 위에 떠 있는 칩처럼 읽혀서,
                  "여기 있다"는 신호보다 그 도형 자체가 먼저 눈에 들어왔다. 라이트에서는
                  흰 알약이 거의 흰 헤더 위에 얹혀 그림자만 남는 것도 문제였다.

                  대신 이 시스템의 주된 위계 장치인 굵기 대비(800 ↔ 500)에 색을 얹는다.
                  hover 는 색만 올리고 굵기는 그대로 둔다 — 굵기를 같이 올리면 hover 가
                  활성과 구별되지 않고(예전엔 실제로 그랬다), 글자 폭이 변해 흔들린다.
                  초록은 쓰지 않는다. 이 화면의 초록은 촬영 CTA 가 갖고 있다.
                */
                className={`whitespace-nowrap px-3.5 py-2 text-[15px] transition ${
                  active
                    ? "font-extrabold text-(--hc-text)"
                    : "font-medium text-(--hc-muted) hover:text-(--hc-text)"
                }`}
              >
                {label}
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-3">
          {/*
            사람 아이콘이다 — 폰 하단 탭의 「MY」와 같은 아이콘(MobileTabBar)(2026-11-14).
            예전에는 이름 첫 글자를 라임 원에 넣었는데, 한국 이름은 성이 먼저라 대부분 「김」「이」「박」으로
            보였고, 이름을 넘기지 않는 화면에서는 「MY」로 달라졌다. 라임도 뺐다 — 한 화면의 라임은 촬영 버튼 하나다.
          */}
          <AccountLink />
        </div>
      </div>
    </header>
  );
}
