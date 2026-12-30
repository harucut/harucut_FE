import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { GuestTrialBridge } from "@/components/guest/GuestTrialBridge";
import { SessionExpiryBridge } from "@/components/auth/SessionExpiryBridge";
import { AccountRecoveryBridge } from "@/components/auth/AccountRecoveryBridge";
import { TermsConsentBridge } from "@/components/terms/TermsConsentBridge";
import { ColorThemeScript } from "@/components/theme/ColorThemeScript";
import { ColorThemeSync } from "@/components/theme/ColorThemeSync";
/*
  Pretendard 는 같은 오리진에서 낸다. 예전에는 jsdelivr <link> 였는데 앱 첫 실행(캐시 없음)에서
  서드파티 DNS·TLS 왕복 뒤 시스템 서체 → Pretendard 스왑이 보였고, CDN 이 막히면 서체가 영구
  폴백됐다. dynamic-subset CSS 를 번들에 넣으면 Next 가 참조된 woff2 조각만 /_next/static 으로 옮긴다.
*/
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "./globals.css";
import { ExternalBrowserGate } from "./ExternalBrowserGate";
import { ServiceSurfaceOnly } from "@/components/layout/ServiceSurfaceOnly";
import { SITE_ORIGIN } from "@/constants/company";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_ORIGIN),
  title: "하루컷(harucut) | 온라인 네컷사진 찍기·프레임 꾸미기",
  description: "하루컷은 네컷사진을 찍고 프레임을 직접 꾸미는 온라인 포토부스예요. 앱 설치나 가입 없이 휴대폰·PC 브라우저에서 찍고 저장하고, 무료로 가입하면 배경·스티커·글자로 프레임을 만들 수 있어요.",
  applicationName: "하루컷",
  authors: [{ name: "vailen" }],
  creator: "vailen",
  publisher: "vailen",
  manifest: "/site.webmanifest",
  // 네이버 서치어드바이저 소유 확인(https://www.harucut.com, 2026-12-30). 지우면 등록이 풀린다. 구글은 DNS TXT 로 확인했다.
  verification: { other: { "naver-site-verification": "5072e7bdaf19acdba8ae2bff5b2558287a53c308" } },
  /*
    아이콘은 파일 규칙(app/favicon.ico)이 아니라 여기서만 정한다. 파일 규칙 메타데이터는
    metadata 객체보다 우선하고 루트에만 둘 수 있어서, 행사 레이아웃이 icons 를 바꿔도
    하루컷 favicon 링크가 그대로 남는다(기획 R5 18절, F35). 행사 레이아웃이 icons 를
    지정하면 얕은 병합으로 이 목록 전체가 바뀐다.
  */
  icons: {
    icon: [
      // /favicon.ico 는 행사 화면에서도 브라우저가 직접 묻는 주소라 중립 그림이다. 하루컷 화면은 아래 브랜드 파일을 명시한다.
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
    ],
    apple: "/apple-touch-icon.png",
  },
  // 제목·설명은 적지 않는다. 비워 두면 Next 가 페이지마다 자기 title·description 을 넣는다 —
  // 적어 두면 어느 페이지를 공유해도 홈 소개가 나온다.
  openGraph: {
    url: "./", // 페이지마다 자기 주소가 된다
    siteName: "하루컷",
    locale: "ko_KR",
    images: ["/og-image.png"],
    type: "website",
  },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  // 시스템 선호 기준 초깃값. 저장된 선호가 다르면 lib/colorTheme.ts 가 첫 페인트 전에 덮어쓴다.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fafaf7" },
    { media: "(prefers-color-scheme: dark)", color: "#0b0b0c" },
  ],
  // standalone(홈 화면 설치)로 뜨면 노치·홈 인디케이터 영역까지 화면이 된다.
  // cover 를 켜야 env(safe-area-inset-*) 가 실제 값을 갖는다.
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ko" suppressHydrationWarning>
      <body>
        <ColorThemeScript />
        {/* 인앱 브라우저 → 외부 브라우저 전환은 행사 참가에도 필요하다. 가르지 않는다. */}
        <ExternalBrowserGate />
        {/*
          개인 계정 팝업과 개인 색 테마는 행사 화면(/e·/r·/booth)에서 돌지 않는다.
          루트 레이아웃은 모든 경로를 감싸므로 여기서 직접 가른다(lib/eventSurface.ts).
        */}
        <ServiceSurfaceOnly>
          <ColorThemeSync />
          <Suspense fallback={null}>
            <GuestTrialBridge />
          </Suspense>
          <Suspense fallback={null}>
            <SessionExpiryBridge />
          </Suspense>
          <Suspense fallback={null}>
            <AccountRecoveryBridge />
          </Suspense>
          <Suspense fallback={null}>
            <TermsConsentBridge />
          </Suspense>
        </ServiceSurfaceOnly>
        {children}
      </body>
    </html>
  );
}
