import type { RemoteFrame } from "@/lib/api-types";
import {
  isAssetFrame,
  parseAssetTitle,
  toServerAssetCatalog,
  toTrustedImageUrl,
} from "./serverAssets";

const url =
  "https://harucuts3.s3.ap-northeast-2.amazonaws.com/uploads/users/1/components/heart.png?X-Amz-Signature=test";
const frame = (title: string, frameId = 1): RemoteFrame => ({
  title,
  frameId,
  frameType: "CLASSIC",
  isSystem: true,
  source: url,
  components: [],
});

test.each([
  ["[스티커] 웨딩/하트", "sticker", "웨딩", "하트"],
  [" ［ STICKER ］ 여행 / 비행기 ", "sticker", "여행", "비행기"],
  ["【bg】Wedding/Ivory", "background", "Wedding", "Ivory"],
  ["[배경] 벚꽃", "background", null, "벚꽃"],
])("소재 이름 %s을 분류한다", (title, kind, category, name) => {
  expect(parseAssetTitle(title)).toEqual({ kind, category, name });
});
test.each([
  "[프레임] [배경] 봄",
  "[이벤트] 봄",
  "배경 벚꽃",
  "[constructor] x",
  "[__proto__] x",
  undefined,
])("프레임 이름 %s은 자산이 아니다", (title) => {
  expect(parseAssetTitle(title)).toBeNull();
});
test.each([
  "http://harucuts3.s3.ap-northeast-2.amazonaws.com/uploads/users/1/components/a.png",
  "https://harucuts3.s3.ap-northeast-2.amazonaws.com.evil.test/uploads/users/1/components/a.png",
  "https://evil.test/uploads/users/1/components/a.png",
  "data:image/png;base64,x",
  "/stickers/a.png",
  url.replace("heart.png", "heart.svg"),
  url.replace("/components/", "/private/"),
])("허용되지 않은 이미지 주소 %s을 거부한다", (value) =>
  expect(toTrustedImageUrl(value)).toBeNull(),
);
test("시스템 자산만 등록 순서로 모으고 배경 색과 이미지를 구분한다", () => {
  const catalog = toServerAssetCatalog([
    frame("[스티커] 여행/별", 6),
    frame("[스티커] 웨딩/하트", 2),
    { ...frame("[배경] 바다", 3), background: { type: "IMAGE", url } },
    { ...frame("[배경] 아이보리", 4), background: { type: "COLOR", value: "fffFeE" } },
    { ...frame("[배경] 오류", 5), background: { type: "COLOR", value: "red" } },
    { ...frame("[스티커] 내 프레임"), isSystem: false },
    frame("기본 프레임"),
    frame("[스티커]"),
  ]);
  expect(catalog.stickers.map((a) => a.id)).toEqual(["server-2", "server-6"]);
  expect(catalog.backgrounds.map((a) => [a.imageUrl, a.color])).toEqual([
    [url, null],
    [null, "#ffffee"],
  ]);
  expect(isAssetFrame(frame("[스티커]"))).toBe(true);
  expect(isAssetFrame({ ...frame("[스티커] 하트"), isSystem: false })).toBe(false);
});

// 3차 정리(2026-12-25) — 실행된 적 없던 갈래를 지금 동작 그대로 묶는다.
test.each([
  ["[스티커] /하트", "sticker", null, "하트"],
  ["[스티커]   /  ", "sticker", null, ""],
  ["[배경] 웨딩/봄/벚꽃", "background", "웨딩", "봄/벚꽃"],
  [`[스티커] ${"가".repeat(25)}/${"나".repeat(45)}`, "sticker", "가".repeat(20), "나".repeat(40)],
  ["[ＢＧ] 전각", "background", null, "전각"],
])("소재 이름 %s 의 분류·이름을 자른다", (title, kind, category, name) => {
  expect(parseAssetTitle(title)).toEqual({ kind, category, name });
});
test.each([undefined, null, "", "   ", "not a url"])("주소가 %j 이면 믿지 않는다", (value) => {
  expect(toTrustedImageUrl(value)).toBeNull();
});
test.each([
  ["계정 정보가 붙음", url.replace("https://", "https://user:pw@")],
  ["포트가 붙음", url.replace(".amazonaws.com/", ".amazonaws.com:8443/")],
  ["다른 지역", url.replace("ap-northeast-2", "us-east-1")],
  ["하위 폴더가 더 있음", url.replace("/components/", "/components/sub/")],
])("%s 이면 믿지 않는다", (_label, value) => {
  expect(toTrustedImageUrl(value)).toBeNull();
});
test("frames 폴더와 대문자 확장자도 믿는다", () => {
  const frames = url.replace("/components/heart.png", "/frames/bg.JPEG");
  expect(toTrustedImageUrl(frames)).toBe(frames);
});
test("그림 주소를 믿을 수 없는 소재는 목록에서 뺀다", () => {
  const untrusted = "https://evil.test/a.png";
  const catalog = toServerAssetCatalog([
    { ...frame("[스티커] 주소 없음", 1), source: undefined as unknown as string },
    { ...frame("[스티커] 남의 주소", 2), source: untrusted },
    { ...frame("[배경] 남의 그림", 3), background: { type: "IMAGE", url: untrusted } },
    { ...frame("[배경] 그림 주소 없음", 4), background: { type: "IMAGE", key: "uploads/x.png" } },
    frame("[배경] 배경 정보 없음", 5),
    // 미리보기 주소는 못 믿어도 배경 그림이 성하면 그 그림을 미리보기로 쓴다.
    { ...frame("[배경] 미리보기 없음", 6), source: untrusted, background: { type: "IMAGE", url } },
    { ...frame("[배경] # 붙은 색", 7), source: untrusted, background: { type: "COLOR", value: "#ABCDEF" } },
  ]);
  expect(catalog.stickers).toEqual([]);
  expect(catalog.backgrounds.map((a) => [a.id, a.imageUrl, a.thumbUrl, a.color])).toEqual([
    ["server-6", url, url, null],
    ["server-7", null, null, "#abcdef"],
  ]);
});
