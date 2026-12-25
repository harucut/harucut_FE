import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { MARKETING_ACCENT } from "@/constants/colors";

/**
 * 마케팅 화면 맨 아래의 초록 「시작하기」 띠. 화면마다 제목 한 줄만 다르다(/ · /features · /frame-maker).
 * `tightTop` 은 앞 구획이 아래 여백을 이미 가진 화면(랜딩)에서 위 여백을 20px 로 줄인다.
 */
export function MarketingCtaBand({ title, tightTop = false }: { title: string; tightTop?: boolean }) {
  return (
    <section className={`mx-auto max-w-290 px-7 pb-22.5 ${tightTop ? "pt-5" : "pt-14"}`}>
      <div
        // 폰에서 좌우 40px 여백이면 제목에 184~254px 밖에 안 남아 30px 글자가 두세 줄로 접힌다
        // (랜딩에서는 "네 컷"이 갈라졌다). 좁은 화면에선 여백과 글자를 함께 줄인다.
        className="flex flex-wrap items-center justify-between gap-5 rounded-3xl px-6 py-8 sm:px-10 sm:py-9"
        style={{ background: MARKETING_ACCENT }}
      >
        <h2 className="text-[24px] font-extrabold tracking-[-1px] sm:text-[30px]" style={{ color: "#141803" }}>
          {title}
        </h2>
        <Link
          href="/login"
          className="hc-button-neutral inline-flex h-12 shrink-0 items-center gap-2 rounded-full px-7 text-[15px] font-extrabold"
        >
          시작하기 <ArrowRight className="h-4.75 w-4.75" />
        </Link>
      </div>
    </section>
  );
}
