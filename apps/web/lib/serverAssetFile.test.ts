import { fetchServerAssetFile } from "./serverAssetFile";
import { decodeImageFile } from "./imageDecode";
jest.mock("./imageDecode", () => ({ decodeImageFile: jest.fn() }));
const url =
  "https://harucuts3.s3.ap-northeast-2.amazonaws.com/uploads/users/1/components/heart.png";
const originalFetch = global.fetch;
beforeEach(() => {
  global.fetch = jest
    .fn()
    .mockResolvedValue({
      ok: true,
      headers: new Headers(),
      blob: async () => new Blob(["pixels"], { type: "image/png" }),
    });
  jest
    .mocked(decodeImageFile)
    .mockResolvedValue({ source: {} as CanvasImageSource, width: 512, height: 512 });
});
afterEach(() => {
  global.fetch = originalFetch;
  jest.clearAllMocks();
});
test("검증한 파일 한 번만 내려받고 같은 파일의 크기를 확인한다", async () => {
  const file = await fetchServerAssetFile(url);
  expect(file.name).toBe("heart.png");
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(global.fetch).toHaveBeenCalledWith(
    url,
    expect.objectContaining({ credentials: "omit" }),
  );
  expect(decodeImageFile).toHaveBeenCalledWith(file);
});
test("임의 호스트에는 요청하지 않는다", async () => {
  await expect(fetchServerAssetFile("https://evil.test/heart.png")).rejects.toThrow();
  expect(global.fetch).not.toHaveBeenCalled();
});
test("화소 제한을 넘는 이미지는 적용하지 않는다", async () => {
  jest
    .mocked(decodeImageFile)
    .mockResolvedValue({ source: {} as CanvasImageSource, width: 8000, height: 8000 });
  await expect(fetchServerAssetFile(url)).rejects.toThrow("크기가 너무 크거나");
});
test("서명 만료 응답은 이미지로 적용하지 않는다", async () => {
  jest.mocked(global.fetch).mockResolvedValue({ ok: false } as Response);
  await expect(fetchServerAssetFile(url)).rejects.toThrow("다시 선택");
});

// 3차 정리(2026-12-25) — 실행된 적 없던 갈래를 지금 동작 그대로 묶는다.
test.each([
  ["빈 파일", new Blob([], { type: "image/png" })],
  ["10MB 초과", new Blob([new Uint8Array(10 * 1024 * 1024 + 1)], { type: "image/png" })],
])("받은 바이트가 %s 이면 풀어 보지 않고 거절한다", async (_label, blob) => {
  jest.mocked(global.fetch).mockResolvedValue({ ok: true, headers: new Headers(), blob: async () => blob } as unknown as Response);
  await expect(fetchServerAssetFile(url)).rejects.toThrow("10MB 이하 소재만 사용할 수 있어요.");
  expect(decodeImageFile).not.toHaveBeenCalled();
});
test("서버가 알린 크기가 10MB 를 넘으면 받기 전에 거절한다", async () => {
  const blob = jest.fn();
  jest.mocked(global.fetch).mockResolvedValue({
    ok: true,
    headers: new Headers({ "content-length": String(10 * 1024 * 1024 + 1) }),
    blob,
  } as unknown as Response);
  await expect(fetchServerAssetFile(url)).rejects.toThrow("소재를 불러오지 못했어요. 다시 선택해 주세요.");
  expect(blob).not.toHaveBeenCalled();
});
test("풀 수 없는 그림은 적용하지 않는다", async () => {
  jest.mocked(decodeImageFile).mockResolvedValue(null);
  await expect(fetchServerAssetFile(url)).rejects.toThrow("소재의 크기가 너무 크거나 읽을 수 없어요.");
});
test("파일 이름은 주소의 마지막 마디, 형식은 받은 그대로다", async () => {
  jest.mocked(global.fetch).mockResolvedValue({
    ok: true,
    headers: new Headers(),
    blob: async () => new Blob(["pixels"], { type: "image/webp" }),
  } as unknown as Response);
  const file = await fetchServerAssetFile(`${url.replace("heart.png", "my%20bg.WEBP")}?X-Amz-Signature=s`);
  expect(file.name).toBe("my%20bg.WEBP");
  expect(file.type).toBe("image/webp");
});
