const mockGet = jest.fn();
const mockPost = jest.fn();

jest.mock("@/lib/clientApi", () => ({
  clientApi: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
}));

import {
  MAX_UPLOAD_BYTES,
  PRESIGNED_UPLOAD_TYPES,
  UploadValidationError,
  getImageUrlByKey,
  isSupportedUploadFile,
  resolveUpload,
  resolveUploadContentType,
  uploadToS3WithPresigned,
} from "@/lib/presignedUploadApi";

/** presign 발급 응답(봉투째). */
function presigned(key: string, file: string) {
  return {
    data: {
      code: "GEN-000",
      status: 200,
      message: null,
      data: {
        key,
        uploadUrl: `https://example.com/upload/${file}?sig=1`,
        contentType: "image/png",
        expiresIn: "PT24H",
      },
    },
    ok: true,
    status: 200,
    headers: new Headers(),
  };
}

describe("presigned upload flow", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn();
  });

  it("maps jpg files to the swagger JPEG enum", () => {
    const jpg = new File(["x"], "photo.jpg", { type: "image/jpeg" });
    expect(resolveUploadContentType(jpg)).toBe("JPEG");
  });

  it("keeps the original filename when its extension is already supported", () => {
    const jpg = new File(["x"], "photo.JPG", { type: "image/jpeg" });
    expect(resolveUpload(jpg)).toEqual({ contentType: "JPEG", filename: "photo.jpg" });
  });

  // 서버는 filename 확장자와 contentType이 같은 enum 항목에 동시에 속해야만 presign을 내준다.
  // 확장자가 지원 목록 밖이면(.jfif 등) 파일명을 형식에 맞춰 고쳐 보내야 415가 안 난다.
  it("normalizes the filename when only the MIME type is supported", () => {
    const jfif = new File(["x"], "windows-download.jfif", { type: "image/jpeg" });
    expect(resolveUpload(jfif)).toEqual({
      contentType: "JPEG",
      filename: "windows-download.jpg",
    });
  });

  // 파일명은 호출부가 지어내기도 해서(확장자를 .jpg로 고정하는 식) 바이트와 어긋날 수 있다.
  // 형식 판정은 MIME이 이겨야 PNG를 image/jpeg로 올리는 사고가 안 난다.
  it("prefers the MIME type over a mismatched filename extension", () => {
    const png = new File(["x"], "theme-photo-1700000000000.jpg", {
      type: "image/png",
    });

    expect(resolveUpload(png)).toEqual({
      contentType: "PNG",
      filename: "theme-photo-1700000000000.png",
    });
  });

  it("rejects unsupported formats with a Korean message", () => {
    const heic = new File(["x"], "iphone.heic", { type: "image/heic" });

    expect(() => resolveUploadContentType(heic)).toThrow(
      /PNG·JPG·WEBP·GIF·HEIC만 올릴 수 있어요/,
    );
    expect(isSupportedUploadFile(heic)).toBe(false);
    expect(
      isSupportedUploadFile(new File(["x"], "ok.webp", { type: "image/webp" })),
    ).toBe(true);
  });

  it("sends the presigned content type as the S3 PUT header", async () => {
    mockPost.mockResolvedValueOnce(presigned("uploads/users/u/photo.png", "photo.png"));
    (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: true, status: 200 });

    await uploadToS3WithPresigned({
      file: new File(["x"], "photo.png", { type: "image/png" }),
      type: PRESIGNED_UPLOAD_TYPES.FOURCUT_SOURCE,
    });

    // 서명에 content-type이 포함돼 있어(X-Amz-SignedHeaders=content-type;host)
    // 헤더가 빠지거나 다르면 S3가 403 SignatureDoesNotMatch로 거절한다.
    expect(global.fetch).toHaveBeenCalledWith(
      "https://example.com/upload/photo.png?sig=1",
      expect.objectContaining({
        method: "PUT",
        headers: { "Content-Type": "image/png" },
      }),
    );

    // presign 요청 바디는 네 필드 전부 required 다. fileSize 가 빠지면 400 GEN-003.
    expect(mockPost).toHaveBeenCalledWith("/api/client/user/files/presigned-upload", {
      type: "FOURCUT_SOURCE",
      filename: "photo.png",
      contentType: "PNG",
      fileSize: 1,
    });
  });

  // 부르는 곳(프레임 미리보기·합성 원본·프로필)이 전부 key 만 쓴다. 조회용 URL 을 만들려고
  // presigned-img 를 장마다 한 번 더 부르지 않는다(합성 원본은 4장이면 4번이었다).
  it("업로드는 presigned-img 를 부르지 않고 key 만 돌려준다", async () => {
    mockPost.mockResolvedValueOnce(presigned("temp/users/u/fourcut/source-1.png", "source-1.png"));
    (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: true, status: 200 });

    const result = await uploadToS3WithPresigned({
      file: new File(["x"], "source-1.png", { type: "image/png" }),
      type: PRESIGNED_UPLOAD_TYPES.FOURCUT_SOURCE,
    });

    expect(mockGet).not.toHaveBeenCalled();
    expect(result).toEqual({ key: "temp/users/u/fourcut/source-1.png" });
  });

  /*
    fileSize 는 위아래가 다 막혀 있다 — `@Positive @Max(10485760)` 이라 0 은 400 GEN-003 이다
    (실측: `{"field":"fileSize","message":"파일 크기는 0보다 커야 합니다."}`).
    스웨거 JSON 의 `minimum: 0` 만 보고 하한이 없다고 읽으면 안 된다.

    걸러내지 않으면 발급 요청이 한 번 나갔다가 400 으로 돌아오고, 화면은 우리가 준비한
    한국어 문구 대신 에러 코드 매핑 결과를 띄운다. `UploadValidationError` 로 던져야
    마이페이지가 "우리가 걸러낸 것"으로 알아보고 그 문구를 그대로 보여 준다.
  */
  it("0바이트 파일은 발급 요청 자체를 하지 않는다", async () => {
    const empty = new File([], "empty.png", { type: "image/png" });
    expect(empty.size).toBe(0);

    await expect(
      uploadToS3WithPresigned({
        file: empty,
        type: PRESIGNED_UPLOAD_TYPES.PROFILE,
      }),
    ).rejects.toThrow(UploadValidationError);

    expect(mockPost).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  // 하한을 한 칸 어긋나게 잡으면 1바이트가 막힌다. 서버가 받아 주는 최솟값은 통과해야 한다.
  it("1바이트 파일은 그대로 발급 요청한다", async () => {
    mockPost.mockResolvedValueOnce(presigned("uploads/users/u/profile/one-byte.png", "one-byte.png"));
    (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: true, status: 200 });

    await uploadToS3WithPresigned({
      file: new File(["x"], "one-byte.png", { type: "image/png" }),
      type: PRESIGNED_UPLOAD_TYPES.PROFILE,
    });

    expect(mockPost).toHaveBeenCalledWith(
      "/api/client/user/files/presigned-upload",
      expect.objectContaining({ fileSize: 1 }),
    );
  });

  it("10MB 를 넘으면 발급 요청 자체를 하지 않는다", async () => {
    await expect(
      uploadToS3WithPresigned({
        file: new File([new Uint8Array(MAX_UPLOAD_BYTES + 1)], "cut.jpg", { type: "image/jpeg" }),
        type: PRESIGNED_UPLOAD_TYPES.FOURCUT_SOURCE,
      }),
    ).rejects.toThrow(/10MB/);

    expect(mockPost).not.toHaveBeenCalled();
  });
});

describe("getImageUrlByKey", () => {
  beforeEach(() => jest.clearAllMocks());

  // 서버 계약은 Response<String> — data 가 URL 문자열 그 자체다.
  it("서버가 준 URL 문자열을 쓴다", async () => {
    mockGet.mockResolvedValueOnce({ data: { code: "GEN-000", status: 200, message: null, data: " https://example.com/a.png?sig=2 " } });

    expect(await getImageUrlByKey("uploads/a.png")).toBe("https://example.com/a.png?sig=2");
    expect(mockGet).toHaveBeenCalledWith(
      `/api/client/user/files/presigned-img?key=${encodeURIComponent("uploads/a.png")}`,
    );
  });

  it("문자열이 아니거나 비어 있으면 null", async () => {
    mockGet.mockResolvedValueOnce({ data: { data: { url: "https://example.com/x.png" } } });
    expect(await getImageUrlByKey("k")).toBeNull();

    mockGet.mockResolvedValueOnce({ data: { data: "   " } });
    expect(await getImageUrlByKey("k")).toBeNull();
  });

  it("조회가 실패하면 null 이다 — 호출부가 색으로 채운다", async () => {
    mockGet.mockRejectedValueOnce(new Error("Request failed with status code 500"));
    expect(await getImageUrlByKey("k")).toBeNull();
  });

  it("key 가 없으면 부르지 않는다", async () => {
    expect(await getImageUrlByKey("")).toBeNull();
    expect(mockGet).not.toHaveBeenCalled();
  });
});

/*
  3차 정리(2026-12-25) — 실행된 적 없던 갈래를 지금 동작 그대로 묶는다.
  서버는 filename 의 확장자와 contentType 이 같은 항목일 때만 주소를 내준다(아니면 415 GEN-051).
*/
describe("resolveUpload — 형식과 파일명 표", () => {
  it.each([
    // [파일명, MIME, 형식, 보내는 파일명]
    ["photo.png", "image/png", "PNG", "photo.png"],
    ["photo.jpeg", "image/jpeg", "JPEG", "photo.jpg"],
    ["photo.JPEG", "", "JPEG", "photo.jpg"],
    ["anim.gif", "image/gif", "GIF", "anim.gif"],
    ["sticker.WebP", "", "WEBP", "sticker.webp"],
    ["photo.jpg", "IMAGE/JPG", "JPEG", "photo.jpg"],
    // 확장자가 없으면 이름 전체가 몸통이다.
    ["clipboard", "image/png", "PNG", "clipboard.png"],
    // 점으로 시작하는 이름은 점 앞이 비어 있어 이름 전체를 몸통으로 본다.
    [".hidden", "image/png", "PNG", ".hidden.png"],
    // 몸통이 빈칸뿐이면 upload 로 채운다.
    ["   .png", "image/png", "PNG", "upload.png"],
    ["", "image/webp", "WEBP", "upload.webp"],
    // 마지막 점만 확장자로 본다. 몸통의 앞뒤 빈칸은 뗀다.
    [" my.photo.final .jfif", "image/jpeg", "JPEG", "my.photo.final.jpg"],
    // 확장자 뒤 빈칸은 떼고 본다(MIME 이 없을 때).
    ["photo.png ", "", "PNG", "photo.png"],
  ])("%j (%j) → %s, %j", (name, type, contentType, filename) => {
    expect(resolveUpload(new File(["x"], name, { type }))).toEqual({ contentType, filename });
  });

  it.each([
    ["iphone.heic", "image/heic", "(image/heic)"],
    // MIME 이 없으면 괄호 안에 파일명을 적는다.
    ["memo.txt", "", "(memo.txt)"],
    ["noext", "", "(noext)"],
    ["doc.pdf", "application/pdf", "(application/pdf)"],
  ])("%j (%j) 는 UploadValidationError — 문구 끝에 %s", (name, type, tail) => {
    const file = new File(["x"], name, { type });
    let thrown: unknown;
    try {
      resolveUpload(file);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(UploadValidationError);
    expect((thrown as Error).message.endsWith(` ${tail}`)).toBe(true);
    expect(isSupportedUploadFile(file)).toBe(false);
  });
});

describe("uploadToS3WithPresigned — 실패가 나가는 모양", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn();
  });

  const png = () => new File(["x"], "photo.png", { type: "image/png" });

  // S3 가 거절한 것은 UploadValidationError 가 아니다 — 영문 문구라 화면에 그대로 띄우면 안 된다.
  it.each([403, 400, 500])("S3 가 %d 을 주면 key 를 돌려주지 않고 던진다", async (status) => {
    mockPost.mockResolvedValueOnce(presigned("uploads/users/u/photo.png", "photo.png"));
    (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: false, status });

    const failure = await uploadToS3WithPresigned({ file: png(), type: PRESIGNED_UPLOAD_TYPES.FOURCUT_SOURCE }).catch((e) => e);

    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(UploadValidationError);
    expect(failure.message).toBe(`S3 upload failed: ${status}`);
  });

  it("지원하지 않는 형식은 발급 요청 전에 막는다", async () => {
    await expect(
      uploadToS3WithPresigned({ file: new File(["x"], "a.heic", { type: "image/heic" }), type: PRESIGNED_UPLOAD_TYPES.FOURCUT_SOURCE }),
    ).rejects.toBeInstanceOf(UploadValidationError);
    expect(mockPost).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("발급 응답에 data 가 없으면 S3 로 보내지 않고 던진다", async () => {
    mockPost.mockResolvedValueOnce({ data: { code: "GEN-000", status: 200 } });
    await expect(uploadToS3WithPresigned({ file: png(), type: PRESIGNED_UPLOAD_TYPES.FOURCUT_SOURCE })).rejects.toThrow();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("발급 요청이 실패하면 그 오류를 그대로 올린다", async () => {
    const denied = Object.assign(new Error("denied"), { code: "GEN-051", status: 415 });
    mockPost.mockRejectedValueOnce(denied);
    await expect(uploadToS3WithPresigned({ file: png(), type: PRESIGNED_UPLOAD_TYPES.FOURCUT_SOURCE })).rejects.toBe(denied);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("정확히 10MB 는 보낸다(상한 포함)", async () => {
    mockPost.mockResolvedValueOnce(presigned("uploads/users/u/big.png", "big.png"));
    (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: true, status: 200 });
    const file = new File([new Uint8Array(MAX_UPLOAD_BYTES)], "big.png", { type: "image/png" });

    await expect(uploadToS3WithPresigned({ file, type: PRESIGNED_UPLOAD_TYPES.FOURCUT_SOURCE })).resolves.toEqual({ key: "uploads/users/u/big.png" });
    expect(mockPost.mock.calls[0][1]).toMatchObject({ fileSize: MAX_UPLOAD_BYTES });
  });
});

describe("getImageUrlByKey — 주소 만들기", () => {
  it("key 는 쿼리에 인코딩해 싣고, 받은 주소의 앞뒤 빈칸은 뗀다", async () => {
    mockGet.mockReset();
    mockGet.mockResolvedValueOnce({ data: { code: "GEN-000", status: 200, data: "  https://cdn.example.com/a.png?sig=1 \n" } });

    await expect(getImageUrlByKey("uploads/users/u 1/a&b.png")).resolves.toBe("https://cdn.example.com/a.png?sig=1");
    expect(mockGet).toHaveBeenCalledWith("/api/client/user/files/presigned-img?key=uploads%2Fusers%2Fu%201%2Fa%26b.png");
  });
});
