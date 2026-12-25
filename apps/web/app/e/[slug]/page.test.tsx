/**
 * @jest-environment node
 *
 * 행사 참가 주소(/e/<slug>)의 서버 쪽 판정 — 탭 제목·색은 그 행사 것이고, 못 받으면 하루컷이 아니라 중립이다(기획 R5 18절).
 */
import { isValidElement, type ReactElement } from "react";
import EventPage from "@/app/e/[slug]/page";
import EventLayout, { generateMetadata, generateViewport } from "@/app/e/[slug]/layout";
import { EventParticipation } from "@/components/participation/EventParticipation";

const mockLoad = jest.fn();
jest.mock("@/lib/event/publicEventServer", () => ({ loadPublicEventOnServer: (...args: unknown[]) => mockLoad(...args) }));
// 화면 자체는 EventParticipation.test.tsx 가 본다. 여기서는 무엇을 넘기는지만 본다.
jest.mock("@/components/participation/EventParticipation", () => ({ EventParticipation: () => null }));

class NotFoundSignal extends Error {}
jest.mock("next/navigation", () => ({
  notFound: () => {
    throw new NotFoundSignal();
  },
}));

const props = (slug: string) => ({ params: Promise.resolve({ slug }) });
const NEUTRAL = {
  description: null,
  applicationName: null,
  authors: null,
  creator: null,
  publisher: null,
  manifest: null,
  icons: { icon: "/event-neutral.svg", apple: "/event-neutral-180.png" },
  robots: { index: false, follow: false },
};

beforeEach(() => mockLoad.mockReset());

describe("메타데이터", () => {
  it("행사 이름을 제목으로 쓰고 하루컷 브랜드 키를 전부 지운다", async () => {
    mockLoad.mockResolvedValue({ name: "봄 박람회" });
    await expect(generateMetadata(props("spring-fair"))).resolves.toEqual({
      ...NEUTRAL,
      title: "봄 박람회",
      openGraph: { title: "봄 박람회", type: "website" },
      twitter: { card: "summary", title: "봄 박람회" },
    });
    expect(mockLoad).toHaveBeenCalledWith("spring-fair");
  });

  it("행사를 못 받으면 「행사 촬영」이다", async () => {
    mockLoad.mockResolvedValue(null);
    await expect(generateMetadata(props("spring-fair"))).resolves.toEqual({
      ...NEUTRAL,
      title: "행사 촬영",
      openGraph: { title: "행사 촬영", type: "website" },
      twitter: { card: "summary", title: "행사 촬영" },
    });
  });
});

describe("주소창 색", () => {
  it("행사 배경색이 6자리 색이면 그 색이다", async () => {
    mockLoad.mockResolvedValue({ name: "봄 박람회", theme: { colors: { bg: "#102030" } } });
    await expect(generateViewport(props("spring-fair"))).resolves.toEqual({ themeColor: "#102030", viewportFit: "cover" });
  });

  it.each([
    ["행사를 못 받음", null],
    ["테마 없음", { name: "봄 박람회" }],
    ["색이 아닌 값", { name: "봄 박람회", theme: { colors: { bg: "red; background:url(x)" } } }],
  ])("%s 이면 중립 색이다", async (_label, event) => {
    mockLoad.mockResolvedValue(event);
    await expect(generateViewport(props("spring-fair"))).resolves.toEqual({ themeColor: "#f6f6f4", viewportFit: "cover" });
  });
});

describe("본문", () => {
  it("레이아웃은 자식을 그대로 낸다", () => {
    expect(EventLayout({ children: "자식" })).toBe("자식");
  });

  it("서버에서 받은 행사를 참가 화면에 넘긴다(못 받았으면 null — 브라우저가 다시 받는다)", async () => {
    const event = { name: "봄 박람회" };
    mockLoad.mockResolvedValueOnce(event);
    const element = (await EventPage(props("spring-fair"))) as ReactElement<{ slug: string; initialEvent: unknown }>;
    expect(isValidElement(element)).toBe(true);
    expect(element.type).toBe(EventParticipation);
    expect(element.props).toEqual({ slug: "spring-fair", initialEvent: event });

    mockLoad.mockResolvedValueOnce(null);
    const retry = (await EventPage(props("spring-fair"))) as ReactElement<{ initialEvent: unknown }>;
    expect(retry.props.initialEvent).toBeNull();
  });

  // ADR-0007 slug 문법(소문자·숫자·하이픈 3~40자). 다른 모양은 행사 주소가 아니다 — 묻지도 않고 404.
  it.each(["ab", "a".repeat(41), "Spring", "spring_fair", "봄"])("slug %s 는 404", async (slug) => {
    await expect(EventPage(props(slug))).rejects.toBeInstanceOf(NotFoundSignal);
    expect(mockLoad).not.toHaveBeenCalled();
  });
});
