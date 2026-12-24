/**
 * 공유 결과 판정.
 *
 * 이 파일이 지키는 계약은 둘이다.
 *
 * 1. **네이티브 공유 실패를 사용자 취소로 삼키지 않는다.** 호출부(app/history/page.tsx,
 *    app/create/result/page.tsx)는 `cancelled` 에 아무 안내도 띄우지 않고 catch 에서만 문구를
 *    낸다. 그래서 실패를 `cancelled` 로 돌려주면 공유 버튼이 눌러도 아무 일 없는 것처럼 끝난다.
 *    구분 기준은 `reason` 이다 — 사용자가 시트를 닫은 dismissedAction 에는 없고
 *    (apps/mobile/lib/native-bridge.ts 의 shareLink), `Share.share()` 예외와 브리지
 *    타임아웃(lib/nativeBridge.ts 의 request)에는 붙는다.
 *
 * 2. **클립보드가 거부해도 폴백을 끝까지 써 본다.** 공유 직전 presign 왕복 때문에 사용자
 *    제스처가 풀려 writeText 가 거절되는 일이 흔하다. execCommand 까지 실패했을 때만
 *    `CopyFailedError` 를 던져, 호출부가 "링크 준비 실패" 와 갈라 말할 수 있게 한다.
 */
import {
  copyText,
  downloadPhoto,
  isCopyFailedError,
  photoFileType,
  saveImageFromSignedUrl,
  saveImageMessage,
  sharePhoto,
  sharePhotoFile,
  shareOrCopyLink,
  shouldSaveViaShareSheet,
} from "@/lib/share";
import { NativeSaveError } from "@/lib/nativeBridge";
import { enterShell, leaveShell, replyTo, type Posted } from "@/tests/nativeShell";

const LINK = { title: "하루컷", text: "사진 공유 링크", url: "https://harucut.app/m/1" };

/** 클립보드 폴백이 탔는지 보려고 심는다. jsdom 에는 navigator.clipboard 가 없다. */
function stubClipboard(impl: () => Promise<void> = async () => undefined) {
  const writeText = jest.fn(impl);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  return writeText;
}

/** execCommand 폴백을 재려면 직접 심어야 한다. jsdom 은 이 API 를 구현하지 않는다. */
function stubExecCommand(succeeds: boolean) {
  const execCommand = jest.fn(() => succeeds);
  Object.defineProperty(document, "execCommand", { value: execCommand, configurable: true });
  return execCommand;
}

function stubWebShare(impl: () => Promise<void>) {
  const share = jest.fn(impl);
  Object.defineProperty(navigator, "share", { value: share, configurable: true });
  return share;
}

/** 파일 공유가 되는 브라우저(휴대폰)를 흉내 낸다. jsdom 에는 navigator.canShare 가 없다. */
function stubCanShareFiles() {
  Object.defineProperty(navigator, "canShare", { value: () => true, configurable: true });
}

afterEach(() => {
  leaveShell();
  Reflect.deleteProperty(navigator, "clipboard");
  Reflect.deleteProperty(navigator, "share");
  Reflect.deleteProperty(navigator, "canShare");
  Reflect.deleteProperty(document, "execCommand");
});

describe("앱 셸 안", () => {
  it("공유가 끝나면 shared 다", async () => {
    const posted = enterShell(1);
    const clipboard = stubClipboard();

    const pending = shareOrCopyLink(LINK);
    replyTo(posted, "share", { ok: true });

    await expect(pending).resolves.toBe("shared");
    expect(clipboard).not.toHaveBeenCalled();
  });

  it("이유 없는 실패만 취소다 — 시트를 닫은 경우", async () => {
    const posted = enterShell(1);

    const pending = shareOrCopyLink(LINK);
    replyTo(posted, "share", { ok: false });

    await expect(pending).resolves.toBe("cancelled");
  });

  it("이유가 붙은 실패는 던진다 — 취소로 삼키면 호출부가 아무 말도 못 한다", async () => {
    const posted = enterShell(1);
    const clipboard = stubClipboard();

    const pending = shareOrCopyLink(LINK);
    replyTo(posted, "share", { ok: false, reason: "Share activity not found" });

    await expect(pending).rejects.toThrow("Share activity not found");
    // 조용히 링크 복사로 내려앉지도 않는다 — 실패는 실패로 올라가야 한다.
    expect(clipboard).not.toHaveBeenCalled();
  });

  it("이유가 비어 있어도 실패는 실패다 — 기본 문구로 던진다", async () => {
    const posted = enterShell(1);

    const pending = shareOrCopyLink(LINK);
    replyTo(posted, "share", { ok: false, reason: "   " });

    await expect(pending).rejects.toThrow("네이티브 공유에 실패했어요.");
  });

  it("브리지 타임아웃도 실패다 — 셸이 답을 안 주면 던진다", async () => {
    jest.useFakeTimers();
    try {
      enterShell(1);

      const pending = shareOrCopyLink(LINK);
      // 실패를 단언하기 전에 거절이 떠돌지 않도록 미리 잡아 둔다.
      const settled = pending.then(
        (value) => ({ ok: true as const, value }),
        (error: unknown) => ({ ok: false as const, error }),
      );

      jest.advanceTimersByTime(120_000);

      const result = await settled;
      expect(result.ok).toBe(false);
      expect(result).toMatchObject({
        error: expect.objectContaining({ message: "네이티브 응답이 없어요." }),
      });
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("브라우저", () => {
  it("navigator.share 가 되면 shared 다", async () => {
    stubWebShare(async () => undefined);
    const clipboard = stubClipboard();

    await expect(shareOrCopyLink(LINK)).resolves.toBe("shared");
    expect(clipboard).not.toHaveBeenCalled();
  });

  it("AbortError 는 사용자가 닫은 것이라 cancelled 다", async () => {
    stubWebShare(async () => {
      throw new DOMException("share aborted", "AbortError");
    });
    const clipboard = stubClipboard();

    await expect(shareOrCopyLink(LINK)).resolves.toBe("cancelled");
    expect(clipboard).not.toHaveBeenCalled();
  });

  it("공유 API 가 없으면 링크를 복사한다", async () => {
    const clipboard = stubClipboard();

    await expect(shareOrCopyLink(LINK)).resolves.toBe("copied");
    expect(clipboard).toHaveBeenCalledWith(LINK.url);
  });

  it("클립보드가 거부하면 폴백으로 복사한다 — presign 왕복 뒤 제스처가 풀린 경우", async () => {
    const clipboard = stubClipboard(async () => {
      throw new DOMException("write denied", "NotAllowedError");
    });
    const execCommand = stubExecCommand(true);

    await expect(shareOrCopyLink(LINK)).resolves.toBe("copied");
    expect(clipboard).toHaveBeenCalledWith(LINK.url);
    expect(execCommand).toHaveBeenCalledWith("copy");
  });

  it("폴백까지 막히면 CopyFailedError 다 — 링크 준비 실패와 갈라야 한다", async () => {
    stubClipboard(async () => {
      throw new DOMException("write denied", "NotAllowedError");
    });
    const execCommand = stubExecCommand(false);

    const thrown = await shareOrCopyLink(LINK).then(
      () => null,
      (error: unknown) => error,
    );

    expect(execCommand).toHaveBeenCalledWith("copy");
    expect(isCopyFailedError(thrown)).toBe(true);
    // 실패해도 폴백이 심은 textarea 는 걷어낸다.
    expect(document.querySelector("textarea")).toBeNull();
  });
});

/*
  사진 공유(2026-11-15 「카톡으로 바로 보내거나 인스타로 바로 보낼 수 있는, 스토리에 올릴 수도」).

  링크가 아니라 사진 파일을 공유 창에 넘긴다 — 받은 사람에게는 사진만 간다. 파일을 못 넘기는 곳(PC·옛 앱)만 보기 링크로 간다.
  주소는 꼭 필요할 때만 받는다. 파일을 넘길 수 있는데 먼저 서버를 다녀오면 그사이 제스처가 풀려 브라우저가 공유 창을 거절한다.
*/
describe("사진 공유", () => {
  const PHOTO_URL = "https://cdn.example/media/1.jpg?sig=1";
  const photo = () => new File([new Uint8Array([0xff, 0xd8, 0xff])], "우리 넷.jpg", { type: "image/jpeg" });
  const args = (file: File | null) => {
    const getUrl = jest.fn(async () => PHOTO_URL);
    return { getUrl, value: { file, getUrl, filename: "우리 넷.jpg", title: "우리 넷 | 하루컷", text: "사진 공유 링크" } };
  };

  it("앱(판 5)은 네이티브가 주소에서 받아 공유 창에 넘긴다", async () => {
    const posted = enterShell(5);
    const { getUrl, value } = args(null);
    const promise = sharePhoto(value);
    await waitForPosted(posted, "share-image");

    expect(posted).toEqual([expect.objectContaining({ type: "share-image", url: PHOTO_URL, filename: "우리 넷.jpg" })]);
    window.__harucutNativeResolve__?.(posted[0].id!, { ok: true });
    await expect(promise).resolves.toBe("shared");
    expect(getUrl).toHaveBeenCalledTimes(1);
  });

  it("인스타그램은 앱(판 6)이 스토리로 바로 넘긴다", async () => {
    const posted = enterShell(6);
    const promise = sharePhoto({ ...args(null).value, instagramStory: true });
    await waitForPosted(posted, "share-instagram-story");

    expect(posted).toEqual([
      expect.objectContaining({ type: "share-instagram-story", url: PHOTO_URL, filename: "우리 넷.jpg" }),
    ]);
    window.__harucutNativeResolve__?.(posted[0].id!, { ok: true });
    await expect(promise).resolves.toBe("shared");
  });

  it("스토리 바로 보내기를 모르는 옛 앱(판 5)은 인스타그램도 공유 창으로 넘긴다", async () => {
    const posted = enterShell(5);
    const promise = sharePhoto({ ...args(null).value, instagramStory: true });
    await waitForPosted(posted, "share-image");

    expect(posted).toEqual([expect.objectContaining({ type: "share-image", url: PHOTO_URL })]);
    window.__harucutNativeResolve__?.(posted[0].id!, { ok: true });
    await expect(promise).resolves.toBe("shared");
  });

  it("사진 파일 공유를 모르는 옛 앱은 예전처럼 링크를 앱 공유 창에 넘긴다", async () => {
    const posted = enterShell(4);
    const promise = sharePhoto(args(null).value);
    await waitForPosted(posted, "share");

    expect(posted).toEqual([expect.objectContaining({ type: "share", url: PHOTO_URL, message: "사진 공유 링크" })]);
    replyTo(posted, "share", { ok: true });
    await expect(promise).resolves.toBe("shared");
  });

  it("앱에서 사진을 못 받았으면 던진다 — 같은 주소라 링크로 돌려도 열리지 않는다", async () => {
    const posted = enterShell(5);
    const promise = sharePhoto(args(null).value);
    await waitForPosted(posted, "share-image");
    window.__harucutNativeResolve__?.(posted[0].id!, { ok: false, reason: "이미지를 받지 못했어요 (403)" });

    await expect(promise).rejects.toThrow("이미지를 받지 못했어요 (403)");
    expect(posted.some((item) => item.type === "share")).toBe(false);
  });

  it("브라우저는 받아 둔 파일만 넘긴다 — 글자도 링크도 싣지 않고, 주소를 받으러 가지 않는다", async () => {
    stubCanShareFiles();
    const share = stubWebShare(async () => undefined);
    const file = photo();
    const { getUrl, value } = args(file);

    await expect(sharePhoto(value)).resolves.toBe("shared");
    expect(share).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledWith({ files: [file] });
    expect(getUrl).not.toHaveBeenCalled();
  });

  it("공유 창을 닫았으면 거기서 끝난다 — 링크로 다시 띄우지 않는다", async () => {
    stubCanShareFiles();
    const share = stubWebShare(async () => {
      throw new DOMException("share aborted", "AbortError");
    });
    const { getUrl, value } = args(photo());

    await expect(sharePhoto(value)).resolves.toBe("cancelled");
    expect(share).toHaveBeenCalledTimes(1);
    expect(getUrl).not.toHaveBeenCalled();
  });

  it("브라우저가 파일 공유를 거절하면 보기 링크로 간다", async () => {
    stubCanShareFiles();
    const share = stubWebShare(async () => {
      throw new DOMException("not allowed", "NotAllowedError");
    });
    const clipboard = stubClipboard();
    const { getUrl, value } = args(photo());

    await expect(sharePhoto(value)).resolves.toBe("copied");
    expect(share).toHaveBeenLastCalledWith({ title: "우리 넷 | 하루컷", text: "사진 공유 링크", url: PHOTO_URL });
    expect(clipboard).toHaveBeenCalledWith(PHOTO_URL);
    expect(getUrl).toHaveBeenCalledTimes(1);
  });

  it("보기 주소를 못 받으면 던진다 — 복사했다고 말할 것이 없다", async () => {
    const clipboard = stubClipboard();
    const value = { ...args(null).value, getUrl: async () => Promise.reject(new Error("presign failed")) };

    await expect(sharePhoto(value)).rejects.toThrow("presign failed");
    expect(clipboard).not.toHaveBeenCalled();
  });

  it("받는 사람 링크를 주면 파일 대신 그 링크를 보낸다 — 사진 주소는 받으러 가지 않는다", async () => {
    const clipboard = stubClipboard();
    const { getUrl, value } = args(null);

    await expect(sharePhoto({ ...value, link: "https://www.harucut.com/s/tok_0123456789abcdef" })).resolves.toBe("copied");
    expect(clipboard).toHaveBeenCalledWith("https://www.harucut.com/s/tok_0123456789abcdef");
    expect(getUrl).not.toHaveBeenCalled();
  });

  it("파일을 받아 두지 못한 PC 는 보기 링크를 복사한다", async () => {
    const clipboard = stubClipboard();

    await expect(sharePhoto(args(null).value)).resolves.toBe("copied");
    expect(clipboard).toHaveBeenCalledWith(PHOTO_URL);
  });
});

describe("받아 온 사진의 형식", () => {
  it("저장소가 준 사진 형식은 그대로 쓴다", () => {
    expect(photoFileType(new Blob([], { type: "image/png" }), "a.jpg")).toBe("image/png");
  });

  it("형식이 비었거나 octet-stream 이면 이름으로 정한다 — 그대로 두면 브라우저가 파일 공유를 거절한다", () => {
    expect(photoFileType(new Blob([], { type: "application/octet-stream" }), "우리 넷.png")).toBe("image/png");
    expect(photoFileType(new Blob([]), "우리 넷.jpg")).toBe("image/jpeg");
    expect(photoFileType(new Blob([]), "이름")).toBe("image/jpeg");
  });
});

/** sharePhoto 는 주소를 받은 뒤에 보낸다(await). 메시지가 나갈 때까지 기다린다. */
async function waitForPosted(posted: Posted[], type: string) {
  for (let i = 0; i < 50 && !posted.some((item) => item.type === type); i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  if (!posted.some((item) => item.type === type)) throw new Error(`${type} 메시지가 나가지 않았다`);
}

describe("사진 내려받기(PC 의 인스타그램)", () => {
  it("보기 주소를 읽지 못하면 첨부 주소로 받는다 — 보기 주소를 누르면 이 탭이 사진으로 넘어간다", async () => {
    const originalFetch = global.fetch;
    global.fetch = jest.fn().mockRejectedValue(new TypeError("cors")) as unknown as typeof fetch;
    const clicked: string[] = [];
    jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this.href);
    });

    await downloadPhoto({
      file: null,
      getUrl: async () => "https://cdn.example/view.jpg",
      getAttachmentUrl: async () => "https://cdn.example/attachment.jpg",
      filename: "우리 넷.jpg",
    });
    expect(clicked).toEqual(["https://cdn.example/attachment.jpg"]);
    global.fetch = originalFetch;
  });
});

/*
  아래는 2026-12-25 실행 흔적(jest 커버리지)에서 한 번도 지나가지 않은 갈래다. 전부 운영에서 닿는다 —
  행사 결과(EventParticipation·ResultReceiver), 공유 링크 화면(SharedPhotoView), 완성 화면(create/result), 공유 창(PhotoShareSheet).
  화면 시험이 이 모듈을 통째로 대역으로 갈아서 실제 판정이 돈 적이 없었다.
*/

/** 내려받기 링크가 눌린 것을 주소·파일 이름·rel 로 모은다. */
function recordDownloadClicks() {
  const clicks: Array<{ href: string; download: string; rel: string }> = [];
  jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    clicks.push({ href: this.href, download: this.download, rel: this.rel });
  });
  return clicks;
}

/** jsdom 에는 URL.createObjectURL 이 없다. 심고, 되돌리는 함수를 돌려준다. */
function stubObjectUrl() {
  const previousCreate = URL.createObjectURL;
  const previousRevoke = URL.revokeObjectURL;
  const revoke = jest.fn();
  URL.createObjectURL = jest.fn(() => "blob:photo");
  URL.revokeObjectURL = revoke;
  return {
    revoke,
    restore: () => {
      URL.createObjectURL = previousCreate;
      URL.revokeObjectURL = previousRevoke;
    },
  };
}

function stubFetch(impl: () => Promise<unknown>) {
  const previous = global.fetch;
  const fetchMock = jest.fn(impl);
  global.fetch = fetchMock as unknown as typeof fetch;
  return { fetchMock, restore: () => { global.fetch = previous; } };
}

function stubUserAgent(userAgent: string, maxTouchPoints: number) {
  const ua = jest.spyOn(navigator, "userAgent", "get").mockReturnValue(userAgent);
  Object.defineProperty(navigator, "maxTouchPoints", { value: maxTouchPoints, configurable: true });
  return () => {
    ua.mockRestore();
    Reflect.deleteProperty(navigator, "maxTouchPoints");
  };
}

const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1";
const ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36";
const MAC_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15";
const PHOTO = new File(["photo"], "우리 넷.jpg", { type: "image/jpeg" });

describe("주소 복사의 폴백", () => {
  it("execCommand 가 예외로 거절해도 CopyFailedError 로 끝나고, 원인은 그 예외다", async () => {
    const denied = new Error("execCommand blocked");
    Object.defineProperty(document, "execCommand", { value: () => { throw denied; }, configurable: true });

    const thrown = await copyText("https://harucut.app/m/1").then(() => null, (error: unknown) => error);

    expect(isCopyFailedError(thrown)).toBe(true);
    expect((thrown as Error).message).toBe("Clipboard copy failed");
    expect((thrown as Error).cause).toBe(denied);
    expect(document.querySelector("textarea")).toBeNull();
  });

  it("클립보드와 execCommand 가 둘 다 예외면 원인은 먼저 난 클립보드 쪽이다", async () => {
    const first = new DOMException("write denied", "NotAllowedError");
    stubClipboard(async () => { throw first; });
    Object.defineProperty(document, "execCommand", { value: () => { throw new Error("second"); }, configurable: true });

    const thrown = await copyText("https://harucut.app/m/1").then(() => null, (error: unknown) => error);

    expect(isCopyFailedError(thrown)).toBe(true);
    expect((thrown as Error).cause).toBe(first);
  });

  it("클립보드도 execCommand 도 없으면 바로 CopyFailedError 다", async () => {
    const thrown = await copyText("https://harucut.app/m/1").then(() => null, (error: unknown) => error);

    expect(isCopyFailedError(thrown)).toBe(true);
    expect((thrown as Error).cause).toBeUndefined();
  });

  it("폴백이 끝나면 눌렀던 단추로 포커스를 돌려준다", async () => {
    stubExecCommand(true);
    const button = document.createElement("button");
    document.body.appendChild(button);
    button.focus();

    await copyText("https://harucut.app/m/1");

    expect(document.activeElement).toBe(button);
    button.remove();
  });
});

describe("앱에서 사진을 못 넘겼을 때의 문구", () => {
  it("이유가 없거나 비어 있으면 기본 문구로 던진다", async () => {
    for (const reason of [undefined, "   "]) {
      const posted = enterShell();
      const pending = sharePhoto({
        file: null,
        getUrl: async () => "https://cdn.example/view.jpg",
        filename: "우리 넷.jpg",
        title: "하루컷",
      });
      await waitForPosted(posted, "share-image");
      replyTo(posted, "share-image", { ok: false, ...(reason === undefined ? {} : { reason }) });

      await expect(pending).rejects.toThrow("네이티브 공유에 실패했어요.");
      leaveShell();
    }
  });
});

describe("사진 내려받기 — 받아 둔 파일과 보기 주소", () => {
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it("받아 둔 파일이 있으면 주소를 받으러 가지 않고 그 자리에서 받는다. 임시 주소는 30초 뒤에 지운다", async () => {
    jest.useFakeTimers();
    const clicks = recordDownloadClicks();
    const objectUrl = stubObjectUrl();
    const getUrl = jest.fn(async () => "https://cdn.example/view.jpg");
    const getAttachmentUrl = jest.fn(async () => "https://cdn.example/attachment.jpg");
    try {
      await downloadPhoto({ file: PHOTO, getUrl, getAttachmentUrl, filename: "우리 넷.jpg" });

      expect(getUrl).not.toHaveBeenCalled();
      expect(getAttachmentUrl).not.toHaveBeenCalled();
      expect(clicks).toEqual([{ href: "blob:photo", download: "우리 넷.jpg", rel: "noreferrer" }]);
      expect(document.querySelector("a[download]")).toBeNull();

      jest.advanceTimersByTime(29_999);
      expect(objectUrl.revoke).not.toHaveBeenCalled();
      jest.advanceTimersByTime(1);
      expect(objectUrl.revoke).toHaveBeenCalledWith("blob:photo");
    } finally {
      objectUrl.restore();
    }
  });

  it("파일이 없으면 보기 주소에서 자격 없이 받아 와 내려받는다", async () => {
    const clicks = recordDownloadClicks();
    const objectUrl = stubObjectUrl();
    const { fetchMock, restore } = stubFetch(async () => ({ ok: true, blob: async () => new Blob(["jpeg"], { type: "image/jpeg" }) }));
    const getAttachmentUrl = jest.fn(async () => "https://cdn.example/attachment.jpg");
    try {
      await downloadPhoto({ file: null, getUrl: async () => "https://cdn.example/view.jpg", getAttachmentUrl, filename: "우리 넷.jpg" });

      expect(fetchMock).toHaveBeenCalledWith("https://cdn.example/view.jpg", { credentials: "omit", referrerPolicy: "no-referrer" });
      expect(getAttachmentUrl).not.toHaveBeenCalled();
      expect(clicks).toEqual([{ href: "blob:photo", download: "우리 넷.jpg", rel: "noreferrer" }]);
    } finally {
      restore();
      objectUrl.restore();
    }
  });

  it("보기 주소가 실패 응답이면 첨부 주소로 받는다", async () => {
    const clicks = recordDownloadClicks();
    const { restore } = stubFetch(async () => ({ ok: false, status: 403 }));
    try {
      await downloadPhoto({
        file: null,
        getUrl: async () => "https://cdn.example/view.jpg",
        getAttachmentUrl: async () => "https://cdn.example/attachment.jpg",
        filename: "우리 넷.jpg",
      });

      expect(clicks).toEqual([{ href: "https://cdn.example/attachment.jpg", download: "우리 넷.jpg", rel: "noreferrer" }]);
    } finally {
      restore();
    }
  });

  it("보기 주소를 받지 못하면 던진다 — 부르는 쪽이 알린다", async () => {
    await expect(
      downloadPhoto({
        file: null,
        getUrl: async () => { throw new Error("presign"); },
        getAttachmentUrl: async () => "https://cdn.example/attachment.jpg",
        filename: "우리 넷.jpg",
      }),
    ).rejects.toThrow("presign");
  });
});

describe("「사진 저장」을 공유 시트로 할지", () => {
  let restoreUa: (() => void) | null = null;
  afterEach(() => {
    restoreUa?.();
    restoreUa = null;
  });

  it.each([
    ["iPhone 사파리 + 파일 공유 됨", IPHONE_UA, 5, true, true],
    ["iPadOS 사파리(맥으로 보이지만 터치) + 파일 공유 됨", MAC_UA, 5, true, true],
    ["맥 사파리(터치 없음)", MAC_UA, 0, true, false],
    ["Android 크롬 — 공유 시트에 「이미지 저장」이 없다", ANDROID_UA, 5, true, false],
    ["iPhone 인데 파일 공유가 안 되는 브라우저", IPHONE_UA, 5, false, false],
  ])("%s → %s", (_label, userAgent, touchPoints, canShare, expected) => {
    restoreUa = stubUserAgent(userAgent as string, touchPoints as number);
    if (canShare) stubCanShareFiles();

    expect(shouldSaveViaShareSheet(PHOTO)).toBe(expected);
  });

  it("canShare 가 거절(false)하면 쓰지 않는다", () => {
    restoreUa = stubUserAgent(IPHONE_UA, 5);
    Object.defineProperty(navigator, "canShare", { value: () => false, configurable: true });

    expect(shouldSaveViaShareSheet(PHOTO)).toBe(false);
  });

  it("앱 셸 안에서는 쓰지 않는다 — 셸이 사진첩에 바로 넣는다", () => {
    restoreUa = stubUserAgent(IPHONE_UA, 5);
    stubCanShareFiles();
    enterShell(undefined, "ios");

    expect(shouldSaveViaShareSheet(PHOTO)).toBe(false);
  });
});

describe("받아 둔 사진을 공유 시트로", () => {
  it("파일 공유가 안 되는 브라우저면 null — 부르는 쪽이 다음 방법으로 간다", async () => {
    const share = stubWebShare(async () => undefined);

    await expect(sharePhotoFile(PHOTO)).resolves.toBeNull();
    expect(share).not.toHaveBeenCalled();
  });

  it("넘겼으면 shared, 사진 파일만 싣는다", async () => {
    stubCanShareFiles();
    const share = stubWebShare(async () => undefined);

    await expect(sharePhotoFile(PHOTO)).resolves.toBe("shared");
    expect(share).toHaveBeenCalledWith({ files: [PHOTO] });
  });

  it.each([
    ["사용자가 닫음(AbortError)", "AbortError", "cancelled"],
    ["제스처가 풀려 거절됨(NotAllowedError)", "NotAllowedError", null],
    ["그 밖의 거절(DataError)", "DataError", null],
  ])("%s → %s", async (_label, name, expected) => {
    stubCanShareFiles();
    stubWebShare(async () => { throw new DOMException("x", name as string); });

    await expect(sharePhotoFile(PHOTO)).resolves.toBe(expected);
  });
});

describe("서명 주소의 사진을 기기에 저장", () => {
  const URL_ = "https://cdn.example/result.jpg?sig=1";

  afterEach(() => jest.restoreAllMocks());

  it("앱 안에서는 주소를 셸에 넘기고, 저장되면 saved 다", async () => {
    const posted = enterShell();
    const { fetchMock, restore } = stubFetch(async () => ({ ok: true }));
    try {
      const pending = saveImageFromSignedUrl(URL_, "행사 사진.jpg");
      await waitForPosted(posted, "save-url");
      expect(posted.find((item) => item.type === "save-url")).toMatchObject({ url: URL_, filename: "행사 사진.jpg" });
      replyTo(posted, "save-url", { ok: true });

      await expect(pending).resolves.toBe("saved");
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      restore();
    }
  });

  it("앱 안에서 저장이 거절되면 사유를 실은 NativeSaveError 로 던진다 — 브라우저 길로 넘어가지 않는다", async () => {
    const posted = enterShell();
    const clicks = recordDownloadClicks();
    const pending = saveImageFromSignedUrl(URL_, "행사 사진.jpg");
    await waitForPosted(posted, "save-url");
    replyTo(posted, "save-url", { ok: false, reason: "사진첩 저장 권한이 필요해요.", code: "photo-permission-denied" });

    const thrown = await pending.then(() => null, (error: unknown) => error);

    expect(thrown).toBeInstanceOf(NativeSaveError);
    expect((thrown as NativeSaveError).userMessage).toBe("사진첩 저장 권한이 필요해요.");
    expect(clicks).toEqual([]);
  });

  it("브라우저에서 파일 공유가 되면 받아 온 사진을 공유 시트로 넘긴다(shared)", async () => {
    stubCanShareFiles();
    const share = stubWebShare(async () => undefined);
    const clicks = recordDownloadClicks();
    const { fetchMock, restore } = stubFetch(async () => ({ ok: true, blob: async () => new Blob(["jpeg"], { type: "image/jpeg" }) }));
    try {
      await expect(saveImageFromSignedUrl(URL_, "행사 사진.jpg")).resolves.toBe("shared");

      expect(fetchMock).toHaveBeenCalledWith(URL_, { credentials: "omit", referrerPolicy: "no-referrer" });
      const file = (share.mock.calls[0] as unknown as [{ files: File[] }])[0].files[0];
      expect(file.name).toBe("행사 사진.jpg");
      expect(file.type).toBe("image/jpeg");
      expect(clicks).toEqual([]);
    } finally {
      restore();
    }
  });

  it("저장소가 형식을 비워 보내면 JPEG 로 넘긴다", async () => {
    stubCanShareFiles();
    const share = stubWebShare(async () => undefined);
    const { restore } = stubFetch(async () => ({ ok: true, blob: async () => new Blob(["bytes"]) }));
    try {
      await saveImageFromSignedUrl(URL_, "행사 사진.jpg");

      expect((share.mock.calls[0] as unknown as [{ files: File[] }])[0].files[0].type).toBe("image/jpeg");
    } finally {
      restore();
    }
  });

  it("공유 시트를 닫았으면 cancelled 로 끝난다 — 내려받기로 넘어가지 않는다", async () => {
    stubCanShareFiles();
    stubWebShare(async () => { throw new DOMException("closed", "AbortError"); });
    const clicks = recordDownloadClicks();
    const { restore } = stubFetch(async () => ({ ok: true, blob: async () => new Blob(["jpeg"], { type: "image/jpeg" }) }));
    try {
      await expect(saveImageFromSignedUrl(URL_, "행사 사진.jpg")).resolves.toBe("cancelled");
      expect(clicks).toEqual([]);
    } finally {
      restore();
    }
  });

  it.each([
    ["파일 공유가 안 되는 브라우저(PC)", false],
    ["브라우저가 공유를 거절함(NotAllowedError)", true],
  ])("%s 면 받아 온 사진을 내려받는다(downloaded)", async (_label, canShare) => {
    if (canShare) {
      stubCanShareFiles();
      stubWebShare(async () => { throw new DOMException("gesture", "NotAllowedError"); });
    }
    const clicks = recordDownloadClicks();
    const objectUrl = stubObjectUrl();
    const { restore } = stubFetch(async () => ({ ok: true, blob: async () => new Blob(["jpeg"], { type: "image/jpeg" }) }));
    try {
      await expect(saveImageFromSignedUrl(URL_, "행사 사진.jpg")).resolves.toBe("downloaded");
      expect(clicks).toEqual([{ href: "blob:photo", download: "행사 사진.jpg", rel: "noreferrer" }]);
    } finally {
      restore();
      objectUrl.restore();
    }
  });

  it.each([
    ["실패 응답(403)", async () => ({ ok: false, status: 403 })],
    ["교차 출처 읽기 거부", async () => { throw new TypeError("Failed to fetch"); }],
  ])("%s 이면 탭을 옮기지 않고 그 주소를 내려받기 링크로 누른다(downloaded)", async (_label, impl) => {
    const clicks = recordDownloadClicks();
    const { restore } = stubFetch(impl as () => Promise<unknown>);
    try {
      await expect(saveImageFromSignedUrl(URL_, "행사 사진.jpg")).resolves.toBe("downloaded");
      expect(clicks).toEqual([{ href: URL_, download: "행사 사진.jpg", rel: "noreferrer" }]);
    } finally {
      restore();
    }
  });
});

describe("저장 뒤 안내 문구", () => {
  it.each([
    ["saved", "사진첩에 저장했어요."],
    ["shared", "저장을 골랐다면 사진첩이나 「파일」 앱에서 볼 수 있어요."],
    ["downloaded", "내려받기를 시작했어요. 사진첩이나 「파일」, 다운로드 폴더를 확인해 주세요. 없으면 사진을 길게 눌러 저장해 주세요."],
    ["cancelled", null],
  ] as const)("%s → %s", (result, message) => {
    expect(saveImageMessage(result)).toBe(message);
  });
});
