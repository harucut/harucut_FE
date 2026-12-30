"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Camera, Film, Home, LayoutGrid, User, type LucideIcon } from "lucide-react";
import { RecordSourceDialog } from "@/components/shoot/RecordSourceDialog";
import { PUBLIC_SHOOT_ENTRY } from "@/lib/guestTrialShared";
import { isPathActive } from "@/lib/isPathActive";

type MobileTabBarProps = {
  // 공개 페이지 촬영 탭은 API 없이 체험 진입 경로로 이동한다.
  // (proxy가 비회원을 /login으로 막으므로) authed 페이지에서는 미지정.
  publicShoot?: boolean;
  /**
   * 화면에 같은 일을 하는 라임 버튼이 이미 있을 때 켠다(홈의 「지금 찍기」). 탭바의 촬영 버튼은
   * 그동안 무채색으로 물러난다. 라임 알약이 둘이면 어느 쪽을 누를지 다시 생각한다(DESIGN.md 「한 화면 한 라임」).
   */
  quietShoot?: boolean;
};

// 폰/태블릿(< lg)에서만 보이는 앱 스타일 하단 탭바
// (handoff app TabBar: 홈·기록·촬영(FAB)·프레임·MY 5탭).
// 데스크톱(≥ lg)에서는 숨기고 기존 웹 네비게이션을 사용한다.
export function MobileTabBar({ publicShoot = false, quietShoot = false }: MobileTabBarProps) {
  const pathname = usePathname();
  // 가운데 버튼도 홈 카드와 **같은 것**을 연다. 하나는 고르라고 하고 하나는 바로
  // 카메라로 가면, 같아 보이는 두 진입로가 다르게 동작한다.
  const [sourceDialogOpen, setSourceDialogOpen] = useState(false);
  const isActive = (href: string) => isPathActive(pathname, href);

  const shootButtonStyle = quietShoot
    ? { background: "var(--hc-neutral-button-bg)", color: "var(--hc-neutral-button-text)", boxShadow: "0 0 0 1px var(--hc-border), var(--hc-neutral-button-shadow)" }
    : { background: "var(--hc-primary)" };

  const shootButtonClass =
    "-mt-7 grid h-13.5 w-13.5 place-items-center rounded-full text-(--hc-primary-contrast) shadow-(--hc-button-shadow) transition active:brightness-90";

  return (
    <>
    <nav
      aria-label="주요 메뉴"
      className="fixed inset-x-0 bottom-0 z-40 flex min-h-18.5 items-center justify-around border-t border-(--hc-border) bg-(--hc-card) pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-xl lg:hidden"
    >
      <TabLink href="/home" label="홈" icon={Home} active={isActive("/home")} />

      <TabLink href="/history" label="기록" icon={LayoutGrid} active={isActive("/history")} />

      {publicShoot ? (
        <a
          href={PUBLIC_SHOOT_ENTRY}
          aria-label="촬영"
          className={shootButtonClass}
          style={shootButtonStyle}
        >
          <Camera className="h-6.5 w-6.5" />
        </a>
      ) : (
        <button
          type="button"
          aria-label="기록 남기기"
          onClick={() => setSourceDialogOpen(true)}
          className={shootButtonClass}
          style={shootButtonStyle}
        >
          <Camera className="h-6.5 w-6.5" />
        </button>
      )}

      <TabLink href="/theme" label="프레임" icon={Film} active={isActive("/theme")} />

      <TabLink href="/mypage" label="MY" icon={User} active={isActive("/mypage")} />
    </nav>
    <RecordSourceDialog
      open={sourceDialogOpen}
      onClose={() => setSourceDialogOpen(false)}
    />
    </>
  );
}

/**
 * 탭 하나. **지금 있는 탭과 아닌 탭이 한눈에 갈려야 한다**(2026-12-04 「내가 어디 있는지」).
 * 예전에는 둘 다 진한 글자(--hc-text / --hc-muted)라 폰에서 어느 탭인지 잘 안 보였다.
 * 들어간 탭은 잉크 + 굵은 선·글자, 나머지는 회색이다. 아이콘은 비활성 회색(--hc-muted-soft — DESIGN.md 「비활성 전용」)으로
 * 확 물리고, **글자는 --hc-muted** 로 둔다 — 11px 글자를 --hc-muted-soft 로 칠하면 대비 3.02 라 WCAG AA(4.5)에
 * 못 미친다(e2e 접근성 시험, 2026-12-04 CI). 아이콘은 글자가 아니라 4.5 대상이 아니다.
 */
function TabLink({ href, label, icon: Icon, active }: { href: string; label: string; icon: LucideIcon; active: boolean }) {
  return (
    <Link
      href={href}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      className={`flex min-h-12 w-14 flex-col items-center justify-center gap-0.5 transition active:opacity-60 ${
        active ? "text-(--hc-text)" : "text-(--hc-muted)"
      }`}
    >
      <Icon
        className={`h-5.75 w-5.75 ${active ? "" : "text-(--hc-muted-soft)"}`}
        strokeWidth={active ? 2.5 : 1.75}
      />
      <span className={`text-[11px] ${active ? "font-extrabold" : "font-medium"}`}>{label}</span>
    </Link>
  );
}
