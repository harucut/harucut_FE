import type { MetadataRoute } from "next";
import { PRICING_VISIBLE, SITE_ORIGIN } from "@/constants/company";

// 로그인 없이 접근 가능한 공개 페이지만 등록한다 (인증 페이지는 noindex)
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: `${SITE_ORIGIN}/`, priority: 1 },
    { url: `${SITE_ORIGIN}/features`, priority: 0.7 },
    { url: `${SITE_ORIGIN}/frame-maker`, priority: 0.7 },
    // 행사(B2B) 랜딩. 결제가 열리기 전까지 실제로 파는 유일한 상품이라 기능 다음으로 둔다.
    { url: `${SITE_ORIGIN}/enterprise`, priority: 0.7 },
    ...(PRICING_VISIBLE ? [{ url: `${SITE_ORIGIN}/pricing`, priority: 0.6 }] : []),
    { url: `${SITE_ORIGIN}/faq`, priority: 0.5 },
    { url: `${SITE_ORIGIN}/terms`, priority: 0.3 },
    { url: `${SITE_ORIGIN}/privacy`, priority: 0.3 },
  ];
}
