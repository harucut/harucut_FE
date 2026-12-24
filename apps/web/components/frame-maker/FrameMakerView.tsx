import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { FramePreview } from "@/components/frame/FramePreview";
import { MarketingFooter } from "@/components/layout/MarketingFooter";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { DEMO_PHOTOS, DEMO_PHOTOS_SMALL, DEMO_WEDDING_PHOTOS } from "@/constants/demoPhotos";
import { DEMO_DECORATED_THEME, DEMO_WEDDING_THEME } from "@/constants/demoTheme";
import { FRAME_CONFIGS } from "@/constants/frames";

/*
  「네컷 프레임 만들기」를 찾아온 사람이 닿는 화면(검색 노출 진단 2026-12-23 P2-6).
  기능 화면(/features)은 촬영·꾸미기·보관 세 축을 한 번에 소개하고, 여기는 프레임 만들기 하나만 끝까지 말한다.
  적는 것은 편집기에 지금 있는 것뿐이다 — 주소가 /create·/theme 으로 시작하면 robots.txt 가 막는다.
*/
const ACCENT = "#C8F135";

// 편집기 패널에 지금 있는 것(BackgroundPanel·AssetPanel·InspectorPanel·레이어 목록).
const TOOLS = [
  ["배경", "색을 고르거나 사진을 깔아요"],
  ["스티커", "30종. 크기와 각도를 자유롭게 바꿔요"],
  ["내 사진", "사진을 올려 스티커처럼 얹고, 배경을 지울 수 있어요"],
  ["글자", "글꼴·크기·색·정렬을 정해요"],
  ["겹치는 순서", "어느 것이 위로 올라올지 정하고, 잠그거나 숨겨요"],
] as const;

const STEPS = [
  ["컷 배치 고르기", "세로, 가로, 네모, 즉석사진 4종 중 하나를 골라요."],
  ["꾸미기", "배경을 깔고 스티커와 글자, 내 사진을 얹어요."],
  ["저장하기", "이름을 붙여 저장해요. 편집하던 내용은 계정에 남아 다른 기기에서 이어서 만들 수 있어요."],
  ["촬영할 때 고르기", "촬영을 시작할 때 저장한 프레임을 고르면 그 프레임으로 네컷사진이 완성돼요."],
] as const;

const QUESTIONS = [
  ["무료인가요?", "네. 지금은 무료로 가입하면 프레임을 만들고 저장할 수 있어요."],
  ["만든 프레임은 언제 쓰나요?", "촬영할 때 골라 쓰면 돼요. 저장해 두면 다음 촬영에도 다시 쓸 수 있어요."],
  ["다른 기기에서 이어서 편집할 수 있나요?", "네. 편집하던 초안이 내 계정에 저장돼서 다른 기기에서 로그인해도 이어서 만들 수 있어요."],
] as const;

export function FrameMakerView() {
  return (
    <main className="hc-stage-dark min-h-dvh bg-[#0B0B0C] text-white">
      <MarketingNav cta="primary" />

      <section className="mx-auto max-w-290 px-7 pb-14 pt-12 sm:pt-16">
        <h1 className="text-[40px] font-black leading-[1.16] tracking-[-1.8px] sm:text-[56px] sm:tracking-[-2.6px]">
          네컷 <span className="hc-accent-word">프레임 만들기</span>
        </h1>
        <p className="mt-6 max-w-130 break-keep text-[16px] leading-[1.7] text-white/75 sm:text-[18px]">
          하루컷에서는 네컷 프레임을 브라우저에서 직접 만들고, 그 프레임으로 바로 촬영할 수 있어요. 만들려면 무료
          가입이 필요해요.
        </p>
      </section>

      {/* 컷 배치 4종 — 제품 렌더러로 그린 실제 배치 */}
      <section className="border-t border-white/10">
        <div className="mx-auto max-w-290 px-7 py-18">
          <h2 className="text-[30px] font-extrabold leading-tight tracking-[-.8px] sm:text-[34px]">컷 배치는 4종이에요</h2>
          <ul className="mt-10 grid grid-cols-2 gap-x-6 gap-y-10 lg:grid-cols-4">
            {FRAME_CONFIGS.map((frame) => (
              <li key={frame.id} className="flex min-w-0 flex-col items-center gap-4">
                {/* 가로 배치만 폭이 기준이다(FRAME_LAYOUTS 의 full). 나머지는 높이로 맞춘다. */}
                <div className="flex h-44 w-full items-center justify-center sm:h-56">
                  {frame.id === "wide-4" ? (
                    <div className="w-full max-w-56">
                      <FramePreview frameId={frame.id} images={DEMO_PHOTOS_SMALL} borderColor="#141416" />
                    </div>
                  ) : (
                    <FramePreview
                      frameId={frame.id}
                      images={DEMO_PHOTOS_SMALL}
                      borderColor="#141416"
                      className="h-full! w-auto!"
                    />
                  )}
                </div>
                <p className="text-[14px] font-bold text-white/85">{frame.name}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* 꾸밀 수 있는 것 + 꾸민 예시 */}
      <section className="border-t border-dashed border-white/12">
        <div className="mx-auto grid max-w-290 items-center gap-12 px-7 py-18 lg:grid-cols-2 lg:gap-20">
          <div className="min-w-0">
            <h2 className="text-[30px] font-extrabold leading-tight tracking-[-.8px] sm:text-[34px]">
              이런 것을 얹을 수 있어요
            </h2>
            <dl className="mt-8 flex flex-col gap-4 border-t border-white/8 pt-6">
              {TOOLS.map(([k, v]) => (
                <div key={k} className="grid gap-1 sm:grid-cols-[7rem_1fr] sm:gap-5">
                  <dt className="text-[14px] font-bold text-white">{k}</dt>
                  <dd className="text-[14px] leading-[1.65] text-white/70">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="flex items-center justify-center gap-4 sm:gap-7">
            <figure className="flex flex-col items-center gap-3">
              <div className="h-[clamp(170px,44vw,320px)] drop-shadow-2xl">
                <FramePreview
                  frameId="grid-4"
                  images={DEMO_PHOTOS}
                  theme={DEMO_DECORATED_THEME}
                  borderColor="#141416"
                  className="h-full! w-auto!"
                />
              </div>
              <figcaption className="text-[12px] text-white/60">스티커와 글자를 얹은 프레임</figcaption>
            </figure>
            <figure className="flex flex-col items-center gap-3">
              <div className="h-[clamp(170px,44vw,320px)] drop-shadow-2xl">
                <FramePreview
                  frameId="grid-4"
                  images={DEMO_WEDDING_PHOTOS}
                  theme={DEMO_WEDDING_THEME}
                  borderColor="#F4F1EA"
                  className="h-full! w-auto!"
                />
              </div>
              <figcaption className="text-[12px] text-white/60">결혼식 프레임</figcaption>
            </figure>
          </div>
        </div>
      </section>

      {/* 만드는 순서 */}
      <section className="border-t border-dashed border-white/12">
        <div className="mx-auto max-w-290 px-7 py-18">
          <h2 className="text-[30px] font-extrabold leading-tight tracking-[-.8px] sm:text-[34px]">만드는 순서</h2>
          <ol className="mt-8 divide-y divide-white/10 border-y border-white/10">
            {STEPS.map(([t, d], i) => (
              <li key={t} className="grid gap-2 py-6 md:grid-cols-[1fr_2fr] md:gap-8">
                <h3 className="text-[18px] font-bold text-white">
                  <span aria-hidden className="mr-3 font-mono text-[13px] font-semibold text-white/60">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  {t}
                </h3>
                <p className="text-[15px] leading-[1.65] text-white/70">{d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* 자주 묻는 것 — 답을 접지 않는다 */}
      <section className="border-t border-dashed border-white/12">
        <div className="mx-auto max-w-290 px-7 py-18">
          <h2 className="text-[30px] font-extrabold leading-tight tracking-[-.8px] sm:text-[34px]">자주 묻는 것</h2>
          <dl className="mt-8 flex flex-col gap-7">
            {QUESTIONS.map(([q, a]) => (
              <div key={q}>
                <dt className="text-[16px] font-bold text-white">{q}</dt>
                <dd className="mt-2 max-w-130 text-[15px] leading-[1.7] text-white/70">{a}</dd>
              </div>
            ))}
          </dl>
          <Link
            href="/features"
            className="mt-9 inline-flex items-center gap-1.5 text-[15px] font-bold text-white hover:opacity-80"
          >
            촬영·보관 기능까지 보기 <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </section>

      <section className="mx-auto max-w-290 px-7 pb-22.5 pt-14">
        <div
          className="flex flex-wrap items-center justify-between gap-5 rounded-3xl px-10 py-9"
          style={{ background: ACCENT }}
        >
          <h2 className="text-[30px] font-extrabold tracking-[-1px]" style={{ color: "#141803" }}>
            내 프레임으로 찍어 볼까요?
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
