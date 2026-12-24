/**
 * @jest-environment node
 *
 * 공유 링크를 받은 사람이 여는 페이지의 서버 쪽 판정 — 미리보기(메타데이터)에 무엇을 싣고, 닫힌 링크·못 닿은 링크에 무엇으로 답하는가.
 */
import { isValidElement, type ReactElement } from "react";
import SharedPhotoPage, { generateMetadata } from "@/app/s/[token]/page";
import { SharedPhotoUnavailable, SharedPhotoView } from "@/components/share/SharedPhotoView";

const mockLoad = jest.fn();
jest.mock("@/lib/server/mediaShareServer", () => ({ loadSharedPhotoOnServer: (...args: unknown[]) => mockLoad(...args) }));

class NotFoundSignal extends Error {}
jest.mock("next/navigation", () => ({
  notFound: () => {
    throw new NotFoundSignal();
  },
}));

const TOKEN = "tok_0123456789abcdef";
const props = (token = TOKEN) => ({ params: Promise.resolve({ token }) });
const photo = (overrides: Record<string, unknown> = {}) => ({
  status: "ok",
  photo: { displayName: "우리 넷.jpg", createdAt: "2026-11-15T14:30:00", imageUrl: "https://s3.example/a/b.jpg?sig=1", downloadUrl: "https://s3.example/d", ...overrides },
});

beforeEach(() => mockLoad.mockReset());

describe("미리보기", () => {
  it("열린 링크는 사진 이름과 이 링크의 그림 주소를 싣고, 설명은 비운다", async () => {
    mockLoad.mockResolvedValue(photo());

    await expect(generateMetadata(props())).resolves.toEqual({
      title: "우리 넷",
      description: null,
      openGraph: { title: "우리 넷", type: "website", siteName: "하루컷", locale: "ko_KR", images: [{ url: `/s/${TOKEN}/image`, alt: "우리 넷" }] },
      twitter: { card: "summary_large_image", title: "우리 넷", images: [`/s/${TOKEN}/image`] },
      robots: { index: false, follow: false },
    });
    expect(mockLoad).toHaveBeenCalledWith(TOKEN);
  });

  it("그림 주소에 넣는 토큰은 인코딩한다", async () => {
    mockLoad.mockResolvedValue(photo());
    const metadata = await generateMetadata(props("a/b?c"));
    expect(metadata.twitter).toMatchObject({ images: ["/s/a%2Fb%3Fc/image"] });
  });

  // 닫힌 링크의 미리보기에 하루컷 소개 그림을 띄우지 않는다 — 사진이 있는 줄 안다.
  it.each(["closed", "unavailable"])("%s 링크는 제목만 남기고 그림·설명을 지운다. 색인은 늘 막는다", async (status) => {
    mockLoad.mockResolvedValue({ status });
    await expect(generateMetadata(props())).resolves.toEqual({
      title: "하루컷",
      description: null,
      openGraph: null,
      twitter: null,
      robots: { index: false, follow: false },
    });
  });
});

describe("본문", () => {
  it("닫힌 링크는 404 로 답한다", async () => {
    mockLoad.mockResolvedValue({ status: "closed" });
    await expect(SharedPhotoPage(props())).rejects.toBeInstanceOf(NotFoundSignal);
  });

  it("못 닿았으면 404 가 아니라 「다시 시도」 화면이다", async () => {
    mockLoad.mockResolvedValue({ status: "unavailable" });
    const element = (await SharedPhotoPage(props())) as ReactElement<{ closed: boolean }>;
    expect(isValidElement(element)).toBe(true);
    expect(element.type).toBe(SharedPhotoUnavailable);
    expect(element.props).toEqual({ closed: false });
  });

  // 내려받는 파일 이름의 확장자. 서명 주소의 쿼리·해시는 보지 않고, 모르면 jpg 다.
  it.each([
    ["https://s3.example/a/b.jpg?sig=1", "jpg"],
    ["https://s3.example/a/b.JPEG", "jpg"],
    ["https://s3.example/a/b.jpeg#frag", "jpg"],
    ["https://s3.example/a/b.png?x=.webp", "png"],
    ["https://s3.example/a/b.WebP", "webp"],
    ["https://s3.example/a/b.gif", "jpg"],
    ["https://s3.example/a/b", "jpg"],
    ["https://s3.example/a.png/b", "jpg"],
  ])("그림 주소 %s → 확장자 %s", async (imageUrl, extension) => {
    mockLoad.mockResolvedValue(photo({ imageUrl }));
    const element = (await SharedPhotoPage(props())) as ReactElement<{ token: string; title: string; extension: string }>;
    expect(element.type).toBe(SharedPhotoView);
    expect(element.props).toEqual({ token: TOKEN, title: "우리 넷", extension });
  });
});
