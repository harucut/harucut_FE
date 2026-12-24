"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { GUEST_MEMBER_ONLY_ITEMS } from "@harucut/shared";
import { MarketingFooter } from "@/components/layout/MarketingFooter";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { DEMO_DECORATED_THEME, DEMO_WEDDING_THEME } from "@/constants/demoTheme";
import { FramePreview } from "@/components/frame/FramePreview";
import { GuestTrialStartButton } from "@/components/guest/GuestTrialStartButton";
import { useRedirectIfAuthenticated } from "@/hooks/useRedirectIfAuthenticated";
import { TapeStrip } from "@/components/ui/TapeStrip";
import type { FrameId } from "@/constants/frames";
import { DEMO_COUPLE_PHOTOS, DEMO_PHOTOS_SMALL, DEMO_TRAVEL_PHOTOS, DEMO_WEDDING_PHOTOS } from "@/constants/demoPhotos";

// STUDIO 마케팅 스테이지는 딥다크 고정(핸드오프 디자인 그대로).
const ACCENT = "#C8F135";

// 랜딩 미리보기는 한 변이 200px 남짓인데 원본은 900x1200 PNG(1.2MB)였다. 같은 파일이
// 화면에 20 번 들어가 첫 로드를 그대로 잡아먹었다. 표시 크기에 맞춘 webp(30KB)를 쓴다.
// 슬롯 넉 장에 서로 다른 사진이 들어간다(constants/demoPhotos.ts 주석 참고).
const HERO_IMAGES = DEMO_PHOTOS_SMALL;

// 둘째(프레임 꾸미기)는 바로 아래 나만의 프레임 섹션이 자세히 다루므로 여기선 한 줄만 걸어둔다.
const STEPS = [
  { t: "네컷사진 찍기", d: "프레임 4종 중 하나를 고르고 8장을 찍어 마음에 드는 4장을 골라요. 찍는 간격은 3초, 5초, 8초 중에 고를 수 있어요." },
  { t: "프레임 꾸미기", d: "무료로 가입하면 배경·스티커·글자로 프레임을 직접 만들어 촬영에 쓸 수 있어요." },
  { t: "저장하기", d: "완성한 사진은 휴대폰이나 PC에 바로 저장해요. 가입하면 기록에 모아 두고 링크로 보낼 수 있어요." },
] as const;

// 가입 전후로 되는 것, 기기, 보관, 인화 — 처음 온 사람과 검색·AI 가 먼저 묻는 다섯 가지.
// 「무료 가입 후」 줄은 FAQ·안내 모달과 같은 목록을 읽는다(@harucut/shared).
const GOOD_TO_KNOW = [
  ["가입 없이", "촬영, 기본 프레임 4종, 테두리 색 고르기, 이미지 저장"],
  ["무료 가입 후", GUEST_MEMBER_ONLY_ITEMS],
  ["쓸 수 있는 기기", "카메라가 있는 휴대폰·태블릿·PC의 브라우저. 앱 설치는 필요 없어요"],
  ["사진 보관", "'가입 없이 체험하기'로 찍은 사진은 서버에 저장하지 않아요. 가입하면 내 기록에 비공개로 보관해요. 행사에서 찍은 사진은 주최자가 정한 기간 동안 보관해요"],
  ["인화", "인화 서비스는 하지 않고 이미지 파일로 저장해요"],
] as const;

// FAQ는 /faq 전용 페이지가 단독으로 맡는다 — 랜딩에 인라인 FAQ는 두지 않고,
// 접근은 헤더 nav와 푸터 링크로만 한다.
// 푸터는 components/layout/MarketingFooter로 분리 — 요금제·FAQ와 공통.

function ShowcaseFrame({
  id,
  images = HERO_IMAGES,
  className = "",
}: {
  id: FrameId;
  images?: string[];
  className?: string;
}) {
  return (
    <FramePreview
      frameId={id}
      images={images}
      borderColor="#0B0B0C"
      className={className}
      // 첫 화면의 그림이다 — lazy 면 LCP 가 스크롤 판정을 기다린다.
      imageLoading="eager"
    />
  );
}

// 읽는 순서는 배치로 전달한다. 정보 없는 자동 강조·진행 바는 두지 않는다.
function HowFilm() {
  return (
    <div className="overflow-hidden rounded-[10px] border border-white/8 bg-[#0E0E0F]">
      <TapeStrip className="border-b border-white/6" />
      <ol className="divide-y divide-white/10 px-7">
        {STEPS.map((step) => (
          <li key={step.t} className="grid gap-2 py-6 md:grid-cols-[1fr_2fr] md:gap-8">
            <h3 className="text-xl font-bold text-white">{step.t}</h3>
            <p className="text-[15px] leading-[1.65] text-white/70">{step.d}</p>
          </li>
        ))}
      </ol>
      <dl className="divide-y divide-white/10 border-t border-white/10 px-7">
        {GOOD_TO_KNOW.map(([k, v]) => (
          <div key={k} className="grid gap-1 py-4 md:grid-cols-[1fr_2fr] md:gap-8">
            <dt className="text-[14px] font-bold text-white">{k}</dt>
            <dd className="text-[14px] leading-[1.65] text-white/70">{v}</dd>
          </div>
        ))}
      </dl>
      <TapeStrip className="border-t border-white/6" />
    </div>
  );
}

function HeroEditorial() {
  return (
    <section className="relative mx-auto flex max-w-290 flex-col items-center justify-center overflow-hidden px-7 pb-16 pt-10 sm:pt-16 text-center">
      {/* 헤드라인 — Pretendard Black, 초대형(type-first) */}
      <div
        className="min-w-0 relative block text-[40px] font-black leading-[1.24] tracking-[-2.4px] sm:text-[60px] lg:text-[76px] lg:leading-[1.18] lg:tracking-[-4px]"
      >
        <h1>
          웹에서 바로 찍는
          <br />
          <span className="hc-accent-word">네컷사진</span>
        </h1>
      </div>
      <div
        className="min-w-0 relative mb-9 mt-6 block max-w-110 text-[16px] leading-[1.6] text-[#B3B3B3] sm:text-[18px]"
      >
        <p>
          하루컷(harucut)은 네컷사진을 찍고 프레임을 직접 꾸미는 온라인 포토부스예요. 앱 설치나
          가입 없이 휴대폰·PC 브라우저에서 바로 찍고 저장할 수 있어요.
        </p>
      </div>

      {/*
        지금 단계의 목표는 "비회원 체험 -> 가입 전환"인데, 그 입구가 랜딩에 없었다.
        헤더 CTA 를 눌러 /login 까지 가야 비회원 체험 버튼을 만났다. 첫 화면에서 바로 연다.
        헤더 CTA 가 이미 초록이라 여기는 흰 버튼을 쓴다(한 화면 한 초록).
      */}
      <div className="min-w-0 relative flex flex-wrap items-center justify-center gap-3">
        {/* 문구는 넘기지 않는다 — 기본값이 곧 로그인 화면·앱과 같은 한 문구다.
            예전에는 여기만 "가입 없이 찍어보기"였는데, 이 체험은 찍기만이 아니라
            이미지 저장까지 되므로 실제보다 작게 말하는 문구이기도 했다. */}
        <GuestTrialStartButton className="hc-button-neutral inline-flex h-12 shrink-0 items-center gap-2 rounded-full px-7 text-[15px] font-extrabold" />
        <Link
          href="/login"
          className="inline-flex items-center gap-1 rounded-full px-4 py-3 text-[14px] font-semibold text-white/80 underline underline-offset-4 transition hover:text-white"
        >
          로그인 <ArrowRight className="h-4 w-4" />
        </Link>
      </div>

      {/* 흩뿌린 폴라로이드 콜라주 — 하단 마감. 뒤쪽 두 장은 다른 사람들의 사진이다(같은 넉 장이 세 번 보였다). */}
      <div
        className="min-w-0 relative mt-12 flex w-full items-end justify-center sm:mt-14"
      >
        <div
          className="-mr-8 h-37.5 drop-shadow-2xl sm:-mr-10 sm:h-49 lg:h-58"
          style={{ transform: "rotate(-12deg) translateY(10px)", zIndex: 1 }}
        >
          <ShowcaseFrame id="classic-4" images={DEMO_TRAVEL_PHOTOS} className="h-full! w-auto!" />
        </div>
        <div
          className="h-47 drop-shadow-2xl sm:h-61 lg:h-72.5"
          style={{ transform: "rotate(3deg)", zIndex: 3 }}
        >
          <ShowcaseFrame id="grid-4" className="h-full! w-auto!" />
        </div>
        <div
          className="-ml-8 h-37.5 drop-shadow-2xl sm:-ml-10 sm:h-49 lg:h-58"
          style={{ transform: "rotate(12deg) translateY(10px)", zIndex: 2 }}
        >
          <ShowcaseFrame id="polaroid-4" images={DEMO_COUPLE_PHOTOS} className="h-full! w-auto!" />
        </div>
      </div>
    </section>
  );
}

/** 이 문서에서 첫 화면이 이미 한 번 떴다. 그 뒤로 다시 뜬 것은 앱 안에서 돌아온 것이라 프록시를 거치지 않았다. */
let landingShown = false;

/** 시험용. */
export function resetLandingEntryForTest() {
  landingShown = false;
}

/**
 * 이 첫 화면을 방금 주소로 새로 받았는가 — 그러면 프록시가 그리기 전에 로그인을 이미 확인했다(proxy.ts isAuthEntry).
 * 이 문서에서 **처음 뜬 첫 화면**만 그렇다. 뒤로 가기로 되살린 화면, 미리 그려 둔 화면(prerender), 앱 안에서 넘어온
 * 화면(처음 연 주소가 다른 곳), 첫 화면에서 다른 화면에 갔다가 앱 안에서 돌아온 화면(내비게이션 기록은 처음 연 그대로다 —
 * Codex CLI 리뷰 #663)은 아니다.
 */
function freshlyCheckedByProxy() {
  const first = !landingShown;
  landingShown = true;
  if (!first) return false;
  const entry = performance.getEntriesByType?.("navigation")[0] as
    | (PerformanceNavigationTiming & { activationStart?: number })
    | undefined;
  if (!entry) return false;
  if (entry.type !== "navigate" && entry.type !== "reload") return false;
  if ((entry.activationStart ?? 0) > 0) return false;
  return new URL(entry.name, window.location.href).pathname === window.location.pathname;
}

export function LandingView() {
  /*
    로그인해 있으면 첫 화면을 건너 홈으로 간다. 대개는 프록시가 화면을 그리기 전에 보낸다(proxy.ts isAuthEntry).
    그래도 첫 화면이 뜨는 경우 — 브라우저가 미리 그려 둔 화면(prefetch·prerender 는 재발급하지 않는다), 뒤로 가기로
    되살린 화면, 앱 안에서 넘어온 화면 — 에는 로그인 화면과 같은 확인을 화면에서 한 번 더 한다.
    없으면 「로그인」을 눌러 로그인 화면에 가야만 홈으로 넘어갔다(2026-12-05 사용자 지적).
    주소로 새로 연 첫 화면은 묻지 않는다 — 프록시가 이미 봤고, 묻으면 로그인하지 않은 방문자마다 서버에 로그인 여부를
    묻게 된다(비회원은 서버를 부르지 않는다, tests/e2e/guest-download.spec.ts).
  */
  useRedirectIfAuthenticated("/home", undefined, freshlyCheckedByProxy);
  return (
    <main className="hc-stage-dark min-h-dvh bg-[#0B0B0C] text-white">
      <MarketingNav cta="primary" />

      <HeroEditorial />

      {/* HOW */}
      <section id="how" className="border-y border-white/10 bg-black">
        <div className="mx-auto max-w-290 px-7 py-19">
          <div className="min-w-0 mb-10">
            <h2 className="text-[40px] font-extrabold leading-[1.05] tracking-[-1.4px]">
              찍고, 꾸미고, 남기고.
              <br />네 컷이면 끝.
            </h2>
          </div>

          <HowFilm />
        </div>
      </section>

      {/* 나만의 프레임 — 프레임 종류(부스도 다 있는 것) 대신, 부스와 겹치지 않는
          유일한 축이자 요금제 1행인 "커스텀 프레임"을 랜딩 주인공으로 세운다. */}
      <section id="custom" className="mx-auto max-w-290 px-7 py-20">
        <div className="grid items-center gap-14 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-16">
          <div className="min-w-0">
            <h2 className="text-[38px] font-extrabold leading-[1.14] tracking-[-1.2px]">
              고르는 게 아니라,
              <br />
              <span className="hc-accent-word">만드는 거예요.</span>
            </h2>
            <p className="mt-6 max-w-105 text-[15px] leading-[1.75] text-white/60">
              부스에선 정해진 프레임에 사진이 박힙니다. 하루컷은 그 위에 스티커를
              붙이고, 글씨를 얹고, 배경을 깎아내요. 같은 네 컷을 찍어도 남는 건
              전부 달라집니다.
            </p>

            <Link
              href="/features"
              className="mt-9 inline-flex items-center gap-1.5 text-[15px] font-bold text-white hover:opacity-80"
            >
              기능 자세히 보기 <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/frame-maker"
              className="mt-4 flex w-fit items-center gap-1.5 text-[15px] font-bold text-white hover:opacity-80"
            >
              네컷 프레임 만들기 <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          {/* 같은 프레임·같은 사진, 프레임 꾸미기만 다르게 — 실제 렌더러로 그린 대비 */}
          <div className="min-w-0">
            {/* 높이로 폭이 정해지는 미리보기 두 장이라, 좁은 화면에서는 높이를 같이 줄여야
                가로로 넘치지 않는다(320px 에서 21px 넘쳤다). clamp 로 매끄럽게 줄인다. */}
            <div className="flex items-center justify-center gap-3 sm:gap-7">
              <div className="h-[clamp(130px,34vw,268px)] opacity-40 grayscale">
                <FramePreview
                  frameId="grid-4"
                  images={HERO_IMAGES}
                  borderColor="#141416"
                  className="h-full! w-auto!"
                />
              </div>

              <div
                aria-hidden
                className="h-0.25 w-6 shrink-0 bg-[repeating-linear-gradient(90deg,rgba(255,255,255,.28)_0_4px,transparent_4px_8px)] sm:w-9"
              />

              <div className="h-[clamp(156px,41vw,320px)] drop-shadow-2xl">
                <FramePreview
                  frameId="grid-4"
                  images={HERO_IMAGES}
                  theme={DEMO_DECORATED_THEME}
                  borderColor="#141416"
                  className="h-full! w-auto!"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/*
        EVENT — 행사(B2B) 축.
        랜딩이 개인 사용자 이야기만 하고 있어서, 행사 주최자가 들어와도 자기 이야기를
        찾을 자리가 없었다. 제품이 파는 두 축 중 하나가 화면에 아예 없던 셈이다.
      */}
      <section id="event" className="border-y border-white/10 bg-black">
        <div className="mx-auto grid max-w-290 items-center gap-12 px-7 py-20 lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-20">
          <div className="flex max-w-140 flex-col items-start gap-5">
            <h2 className="break-keep text-[28px] font-extrabold leading-[1.2] tracking-[-1px] text-white lg:text-[38px]">
              행사에서는 <br className="lg:hidden" />
              링크 한 장, 부스 한 대
            </h2>
            <p className="break-keep text-[15px] leading-[1.75] text-white/70 lg:text-[16px]">
              팬미팅·축제·사내 행사·결혼식에 쓰는 행사용 포토부스예요. 참가자는 앱 설치나 가입
              없이 QR을 찍어 자기 휴대폰으로 찍거나 현장 태블릿에서 찍고, 결과 링크로 사진을
              받아요. 사진은 인화하지 않고 파일로 드려요.
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-3">
              <Link
                href="/enterprise#inquiry"
                className="hc-button-neutral inline-flex h-12 shrink-0 items-center gap-2 rounded-full px-7 text-[15px] font-extrabold w-fit"
              >
                문의하기 <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/enterprise"
                className="inline-flex items-center gap-1 rounded-full px-4 py-3 text-[14px] font-semibold text-white/80 underline underline-offset-4 transition hover:text-white"
              >
                행사 포토부스 자세히 보기 <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
          <figure className="flex flex-col items-center">
            <div className="h-[clamp(300px,92vw,400px)] rotate-2 drop-shadow-2xl">
              <FramePreview
                frameId="grid-4"
                images={DEMO_WEDDING_PHOTOS}
                theme={DEMO_WEDDING_THEME}
                borderColor="#fafaf7"
                className="h-full! w-auto!"
              />
            </div>
          </figure>
        </div>
      </section>

      {/* CTA */}
      <section className="mx-auto max-w-290 px-7 pb-22.5 pt-5">
        <div
          // 모바일에서 좌우 40px 패딩이 제목에 254px 밖에 안 남겨, 30px 글자가 억지로
          // 두 줄로 접혔다(그 바람에 "네 컷"이 갈라졌다). 좁은 화면에선 패딩과 글자를 함께 줄인다.
          className="flex flex-wrap items-center justify-between gap-5 rounded-3xl px-6 py-8 sm:px-10 sm:py-9"
          style={{ background: ACCENT }}
        >
          <h2
            className="text-[24px] font-extrabold tracking-[-1px] sm:text-[30px]"
            style={{ color: "#141803" }}
          >
            하루를 네 컷으로 남겨볼까요?
          </h2>
          <Link
            href="/login"
            className="hc-button-neutral inline-flex h-12 shrink-0 items-center gap-2 rounded-full px-7 text-[15px] font-extrabold"
          >
            시작하기 <ArrowRight className="h-4.75 w-4.75" />
          </Link>
        </div>
      </section>

      <MarketingFooter tone="dark" />
    </main>
  );
}
