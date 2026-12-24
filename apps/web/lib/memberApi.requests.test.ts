/** @jest-environment node */

/**
 * 회원 쪽 작은 API 어댑터들이 보내는 요청과 돌려주는 값(tests/requestCases.ts) —
 * 저장한 프레임(remoteFrameApi)·프레임 초안(frameDraftApi)·내 정보와 구독(userApi)·약관 조회(termsApi)·
 * 사진 공유 링크와 이름(userMediaApi)·도입 문의(inquiryApi)·자산 조회(assetUploadApi).
 *
 * 각 모듈의 기존 테스트는 `clientApi` 를 목으로 바꿔 「보낸 뒤」의 판단만 본다. 여기서는 `fetch` 만 바꾼다.
 */
import * as frames from "@/lib/remoteFrameApi";
import * as drafts from "@/lib/frameDraftApi";
import * as user from "@/lib/userApi";
import { fetchActiveTerms, fetchMyTermsConsents } from "@/lib/termsApi";
import { createMediaShareLink, updateMediaDisplayName } from "@/lib/userMediaApi";
import { submitInquiry } from "@/lib/inquiryApi";
import { getAsset } from "@/lib/assetUploadApi";
import { registerTermsConsentRequiredHandler } from "@/lib/clientApi";
import type { CreateFrameRequest } from "@/lib/frameApi";
import { describeRequestCases, installFetchRecorder, type RequestCase } from "@/tests/requestCases";

const FRAME_BODY = {
  title: "겨울",
  description: "",
  previewKey: "preview/a.png",
  frameType: "GRID_2X2",
  canvasWidth: 1200,
  canvasHeight: 1800,
} as unknown as CreateFrameRequest;
const FRAME_JSON = { title: "겨울", description: "", previewKey: "preview/a.png", frameType: "GRID_2X2", canvasWidth: 1200, canvasHeight: 1800 };

const INQUIRY = {
  contactName: "김하루",
  email: "a@example.com",
  organizerType: "BUSINESS" as const,
  channels: ["BYOD" as const, "BOOTH" as const],
  message: "견적 부탁드려요",
};

const cases: RequestCase[] = [
  // ── 저장한 프레임 ──
  {
    name: "listAllFrames",
    call: () => frames.listAllFrames(),
    method: "GET",
    path: "/api/client/user/frame",
    data: [{ frameId: 1, isSystem: true }, { frameId: 2, isSystem: false }],
    empty: { value: [] },
  },
  {
    name: "listMyFrames(시스템 프레임은 뺀다)",
    call: () => frames.listMyFrames(),
    method: "GET",
    path: "/api/client/user/frame",
    data: [{ frameId: 1, isSystem: true }, { frameId: 2, isSystem: false }, { frameId: 3 }],
    returns: [{ frameId: 2, isSystem: false }, { frameId: 3 }],
    empty: { value: [] },
  },
  { name: "getFrame", call: () => frames.getFrame(12), method: "GET", path: "/api/client/user/frame/12", data: { frameId: 12 }, empty: "throws" },
  { name: "createFrame", call: () => frames.createFrame(FRAME_BODY), method: "POST", path: "/api/client/user/frame", body: FRAME_JSON, data: { frameId: 13 }, empty: "throws" },
  { name: "updateFrame", call: () => frames.updateFrame(12, FRAME_BODY), method: "PUT", path: "/api/client/user/frame/12", body: FRAME_JSON, data: { frameId: 12 }, empty: "throws" },
  { name: "deleteFrame", call: () => frames.deleteFrame(12), method: "DELETE", path: "/api/client/user/frame/12", returns: undefined, empty: { value: undefined } },
  // ── 프레임 초안 ──
  {
    name: "listFrameDrafts(저장한 프레임)",
    call: () => drafts.listFrameDrafts(12),
    method: "GET",
    path: "/api/client/user/frame-drafts?frameId=12",
    data: [{ draftId: "D1" }],
    empty: { value: [] },
  },
  {
    name: "listFrameDrafts(새 프레임)",
    call: () => drafts.listFrameDrafts("new"),
    method: "GET",
    path: "/api/client/user/frame-drafts?frameId=new",
    data: [],
    empty: { value: [] },
  },
  {
    name: "listFrameDrafts(공간의 새 프레임)",
    call: () => drafts.listFrameDrafts("new", "Ws/1"),
    method: "GET",
    path: "/api/client/user/frame-drafts?frameId=new&workspaceId=Ws%2F1",
    data: [],
    empty: { value: [] },
  },
  {
    name: "listFrameDrafts(공간이 null 이면 workspaceId 를 싣지 않는다)",
    call: () => drafts.listFrameDrafts(12, null),
    method: "GET",
    path: "/api/client/user/frame-drafts?frameId=12",
    data: [],
    empty: { value: [] },
  },
  { name: "getFrameDraft", call: () => drafts.getFrameDraft("D/1"), method: "GET", path: "/api/client/user/frame-drafts/D%2F1", data: { draftId: "D/1" }, empty: "throws" },
  {
    name: "createFrameDraft",
    call: () => drafts.createFrameDraft({ frameId: 12, workspaceId: "Ws1", document: { a: 1 }, assetIds: ["As1"] }),
    method: "POST",
    path: "/api/client/user/frame-drafts",
    body: { frameId: 12, workspaceId: "Ws1", document: { a: 1 }, assetIds: ["As1"] },
    empty: "throws",
  },
  {
    name: "updateFrameDraft",
    call: () => drafts.updateFrameDraft("D/1", { revision: 4, document: { a: 2 }, assetIds: [] }),
    method: "PUT",
    path: "/api/client/user/frame-drafts/D%2F1",
    body: { revision: 4, document: { a: 2 }, assetIds: [] },
    empty: "throws",
  },
  { name: "deleteFrameDraft", call: () => drafts.deleteFrameDraft("D/1"), method: "DELETE", path: "/api/client/user/frame-drafts/D%2F1", returns: undefined, empty: { value: undefined } },
  // ── 내 정보 · 구독 ──
  { name: "getMyUserInfo", call: () => user.getMyUserInfo(), method: "GET", path: "/api/client/user-info", cache: "no-store", data: { username: "하루" }, empty: "throws" },
  {
    name: "getSubscriptionUsage",
    call: () => user.getSubscriptionUsage(),
    method: "GET",
    path: "/api/client/user/subscription/usage",
    cache: "no-store",
    data: { tier: "BASIC" },
    empty: "throws",
  },
  {
    name: "getMySubscription",
    call: () => user.getMySubscription(),
    method: "GET",
    path: "/api/client/subscriptions",
    cache: "no-store",
    data: { autoRenew: true },
    empty: { value: null },
  },
  // ── 약관 조회 ──
  { name: "fetchActiveTerms", call: () => fetchActiveTerms(), method: "GET", path: "/api/client/terms", data: [{ code: "tos" }], empty: { value: [] } },
  {
    name: "fetchMyTermsConsents",
    call: () => fetchMyTermsConsents(),
    method: "GET",
    path: "/api/client/auth/terms/consents/me",
    data: [{ code: "tos", status: "AGREED" }],
    empty: { value: [] },
  },
  // ── 사진 공유 링크 · 이름 ──
  {
    name: "createMediaShareLink(토큰 앞뒤 빈칸을 뗀다)",
    call: () => createMediaShareLink(42),
    method: "POST",
    path: "/api/client/user/media/42/share-link",
    data: { token: "  share-token\n" },
    returns: "share-token",
    empty: "throws",
  },
  {
    name: "updateMediaDisplayName(시간대 없는 createdAt 은 한국 시각으로 읽는다)",
    call: () => updateMediaDisplayName(42, "졸업식"),
    method: "PATCH",
    path: "/api/client/user/media/42/display-name",
    body: { displayName: "졸업식" },
    data: { mediaId: 42, displayName: "졸업식", createdAt: "2026-12-25T10:00:00" },
    returns: { mediaId: 42, displayName: "졸업식", createdAt: "2026-12-25T10:00:00+09:00" },
    empty: "throws",
  },
  {
    name: "updateMediaDisplayName(시간대가 붙은 createdAt 은 그대로)",
    call: () => updateMediaDisplayName(42, "졸업식"),
    method: "PATCH",
    path: "/api/client/user/media/42/display-name",
    body: { displayName: "졸업식" },
    data: { mediaId: 42, createdAt: "2026-12-25T01:00:00Z" },
    empty: "throws",
  },
  // ── 도입 문의 · 자산 ──
  {
    name: "submitInquiry",
    call: () => submitInquiry(INQUIRY),
    method: "POST",
    path: "/api/client/public/inquiries",
    body: { contactName: "김하루", email: "a@example.com", organizerType: "BUSINESS", channels: ["BYOD", "BOOTH"], message: "견적 부탁드려요" },
    data: { inquiryId: "In1" },
    empty: "throws",
  },
  { name: "getAsset", call: () => getAsset("As/1"), method: "GET", path: "/api/client/assets/As%2F1", data: { assetId: "As/1", status: "VERIFIED" }, empty: "throws" },
];

describeRequestCases("회원 API 어댑터", cases, { credentials: "include" });

describe("회원 API 어댑터 — 그 밖", () => {
  let recorder: ReturnType<typeof installFetchRecorder>;
  beforeEach(() => {
    recorder = installFetchRecorder();
  });
  afterEach(() => {
    recorder.restore();
    registerTermsConsentRequiredHandler(null);
    jest.useRealTimers();
  });

  it.each([
    ["token 키가 없음", {}],
    ["token 이 null", { token: null }],
    ["token 이 빈칸뿐", { token: "   " }],
  ])("createMediaShareLink — %s 이면 끊는다(빈 주소를 공유하지 않는다)", async (_name, data) => {
    recorder.respondData(data);

    await expect(createMediaShareLink(42)).rejects.toThrow("공유 링크를 받지 못했어요.");
  });

  it.each([
    ["남의·없는 사진", 404, "GEN-031"],
    ["보관 기간이 지난 사진", 403, "SUBS-002"],
  ])("createMediaShareLink — %s 은 서버 코드가 그대로 올라온다(공유 창이 문구를 고른다)", async (_name, status, code) => {
    recorder.respondError(status, code, "거절");

    await expect(createMediaShareLink(42)).rejects.toMatchObject({ name: "ApiRequestError", status, code });
  });

  // 지금 동작을 적어 둔다: 구독 행이 없을 때(404 SUBS-004)는 null 이 아니라 오류로 올라온다.
  // null 은 「200 인데 data 가 없을 때」뿐이다(위 표).
  it("getMySubscription — 404 SUBS-004 는 null 로 눕히지 않고 오류로 올린다", async () => {
    recorder.respondError(404, "SUBS-004", "구독 없음");

    await expect(user.getMySubscription()).rejects.toMatchObject({ name: "ApiRequestError", status: 404, code: "SUBS-004" });
  });

  describe("getSubscriptionUsage 와 약관 재동의 창(TERMS-004)", () => {
    it("기본은 창을 연다 — 재동의가 끝나면 같은 요청을 한 번 더 보낸다", async () => {
      const handler = jest.fn(async () => true);
      registerTermsConsentRequiredHandler(handler);
      recorder.respondError(403, "TERMS-004", "약관 미동의");
      recorder.respondData({ tier: "BASIC" });

      await expect(user.getSubscriptionUsage()).resolves.toEqual({ tier: "BASIC" });

      expect(handler).toHaveBeenCalledTimes(1);
      expect(recorder.sent.map((request) => request.path)).toEqual([
        "/api/client/user/subscription/usage",
        "/api/client/user/subscription/usage",
      ]);
    });

    it("skipTermsGate 면 창을 열지 않고 오류만 올린다", async () => {
      const handler = jest.fn(async () => true);
      registerTermsConsentRequiredHandler(handler);
      recorder.respondError(403, "TERMS-004", "약관 미동의");

      await expect(user.getSubscriptionUsage({ skipTermsGate: true })).rejects.toMatchObject({ status: 403, code: "TERMS-004" });

      expect(handler).not.toHaveBeenCalled();
      expect(recorder.sent).toHaveLength(1);
    });
  });

  describe("응답 없이 멈춘 요청의 종료 상한(30초)", () => {
    /** 끊길 때까지 응답하지 않는 fetch. */
    function hangUntilAborted() {
      recorder.restore();
      const original = global.fetch;
      global.fetch = jest.fn(
        (_input: RequestInfo | URL, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
          }),
      ) as unknown as typeof fetch;
      return () => {
        global.fetch = original;
      };
    }

    it("deleteFrame — 30초가 지나면 끊고 FrameDeleteTimeoutError 로 알린다", async () => {
      jest.useFakeTimers();
      const restore = hangUntilAborted();
      try {
        const settled = frames.deleteFrame(12).then(
          () => null,
          (reason: unknown) => reason,
        );
        await jest.advanceTimersByTimeAsync(29_999);
        expect(global.fetch).toHaveBeenCalledTimes(1);
        await jest.advanceTimersByTimeAsync(1);

        expect(await settled).toMatchObject({ name: "FrameDeleteTimeoutError" });
      } finally {
        restore();
      }
    });

    it("getSubscriptionUsage — 30초가 지나면 끊는다(AbortError)", async () => {
      jest.useFakeTimers();
      const restore = hangUntilAborted();
      try {
        const settled = user.getSubscriptionUsage().then(
          () => null,
          (reason: unknown) => reason,
        );
        await jest.advanceTimersByTimeAsync(30_000);

        expect(await settled).toMatchObject({ name: "AbortError" });
      } finally {
        restore();
      }
    });
  });
});
