import type { Metadata } from "next";
import { LandingView } from "@/components/landing/LandingView";
import { COMPANY } from "@/constants/company";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

// 구글 검색 결과의 사이트 이름과 운영 주체(구조화 데이터). 홈에만 둔다 —
// 루트 레이아웃에 두면 하루컷 이름이 나오면 안 되는 행사 참가 화면에도 따라 나온다.
const siteJsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": "https://www.harucut.com/#website",
      name: "하루컷",
      alternateName: ["harucut", "harucut 하루컷", "harucut.com"],
      url: "https://www.harucut.com/",
      inLanguage: "ko",
      publisher: { "@id": "https://www.harucut.com/#organization" },
    },
    {
      "@type": "Organization",
      "@id": "https://www.harucut.com/#organization",
      name: "하루컷",
      alternateName: ["harucut", "harucut 하루컷", "harucut.com"],
      legalName: COMPANY.name,
      url: "https://www.harucut.com/",
      logo: "https://www.harucut.com/icon-512.png",
    },
  ],
};

export default function LandingPage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(siteJsonLd)
            .replace(/</g, "\\u003c")
            .replace(/>/g, "\\u003e")
            .replace(/&/g, "\\u0026"),
        }}
      />
      <LandingView />
    </>
  );
}
