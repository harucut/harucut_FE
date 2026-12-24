import { renderToStaticMarkup } from "react-dom/server";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import LandingPage from "@/app/page";
import { metadata } from "@/app/layout";

jest.mock("@/components/landing/LandingView", () => ({ LandingView: () => null }));

/*
  운영 주소는 검색엔진이 읽는 네 곳(metadataBase · 홈 구조화 데이터 · robots · sitemap)에 찍힌다.
  기대값을 상수로 조립하지 않고 글자 그대로 적는다 — 상수 값이 바뀌거나 한 곳만 다른 주소를 쓰면 여기서 걸린다.
*/
it("metadataBase 는 운영 주소다", () => {
  expect(String(metadata.metadataBase)).toBe("https://www.harucut.com/");
});

it("robots 는 운영 주소의 sitemap 을 가리킨다", () => {
  expect(robots()).toEqual({
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/home", "/create", "/history", "/theme", "/mypage", "/studio", "/admin", "/api/", "/oauth2/"],
    },
    sitemap: "https://www.harucut.com/sitemap.xml",
  });
});

it("sitemap 은 공개 화면을 운영 주소로 적는다(요금제는 숨긴 동안 뺀다)", () => {
  expect(sitemap()).toEqual([
    { url: "https://www.harucut.com/", priority: 1 },
    { url: "https://www.harucut.com/features", priority: 0.7 },
    { url: "https://www.harucut.com/frame-maker", priority: 0.7 },
    { url: "https://www.harucut.com/enterprise", priority: 0.7 },
    { url: "https://www.harucut.com/faq", priority: 0.5 },
    { url: "https://www.harucut.com/terms", priority: 0.3 },
    { url: "https://www.harucut.com/privacy", priority: 0.3 },
  ]);
});

it("홈의 구조화 데이터는 글자까지 이대로 나간다", () => {
  expect(renderToStaticMarkup(<LandingPage />)).toBe(
    '<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebSite","@id":"https://www.harucut.com/#website","name":"하루컷","alternateName":["harucut","harucut 하루컷","harucut.com"],"url":"https://www.harucut.com/","inLanguage":"ko","publisher":{"@id":"https://www.harucut.com/#organization"}},{"@type":"Organization","@id":"https://www.harucut.com/#organization","name":"하루컷","alternateName":["harucut","harucut 하루컷","harucut.com"],"legalName":"베일런(Vailen)","url":"https://www.harucut.com/","logo":"https://www.harucut.com/icon-512.png"}]}</script>',
  );
});
