import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { MARKETING_ACCENT } from "@/constants/colors";

/** 마케팅 화면 맨 아래의 초록 「시작하기」 띠. 화면마다 제목 한 줄만 다르다(/features · /frame-maker). */
export function MarketingCtaBand({ title }: { title: string }) {
  return (
    <section className="mx-auto max-w-290 px-7 pb-22.5 pt-14">
      <div
        className="flex flex-wrap items-center justify-between gap-5 rounded-3xl px-10 py-9"
        style={{ background: MARKETING_ACCENT }}
      >
        <h2 className="text-[30px] font-extrabold tracking-[-1px]" style={{ color: "#141803" }}>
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
