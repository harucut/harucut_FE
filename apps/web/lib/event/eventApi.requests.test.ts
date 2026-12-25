/** @jest-environment node */

/**
 * 행사 참가·부스·결과 수령 API 어댑터가 보내는 요청과 돌려주는 값(tests/requestCases.ts).
 *
 * 회원 API 와 다른 점을 함께 본다(lib/event/eventTransport.ts 머리말):
 *  - 회원 쿠키를 싣지 않는다(`credentials: "omit"`), 캐시하지 않는다(`no-store`)
 *  - 자격은 종류마다 **헤더 하나**로만 간다 — 참가자 `X-Participant-Token`, 부스 `X-Booth-Token`,
 *    결과 수령 `Authorization: Bearer …`. 다른 종류의 헤더가 함께 실리면 안 된다.
 */
import * as eventApi from "@/lib/event/eventApi";
import { describeRequestCases, installFetchRecorder, type RequestCase } from "@/tests/requestCases";

const PARTICIPANT = { headers: { "x-participant-token": "p-token" }, absentHeaders: ["x-booth-token", "authorization"] };
const BOOTH = { headers: { "x-booth-token": "b-token" }, absentHeaders: ["x-participant-token", "authorization"] };
const RESULT = { headers: { authorization: "Bearer r-token" }, absentHeaders: ["x-participant-token", "x-booth-token"] };
const PUBLIC = { absentHeaders: ["x-participant-token", "x-booth-token", "authorization"] };

const UPLOAD_INPUT = { captureRunId: "Cr1", slotIndex: 2, contentType: "JPEG" as const, fileSize: 12345 };
const COMPOSE_INPUT = { captureRunId: "Cr1", frameVersionId: 8, sourceAssetIds: ["A1", "A2", "A3", "A4"], idempotencyKey: "idem-1" };
const PREVIEW_INPUT = { captureRunId: "Cr1", frameVersionId: 8, text: "축하해요", styleId: "St1" };

const cases: RequestCase[] = [
  // ── 공개 ──
  { name: "getPublicEvent", call: () => eventApi.getPublicEvent("가을/축제"), method: "GET", path: "/api/client/public/events/%EA%B0%80%EC%9D%84%2F%EC%B6%95%EC%A0%9C", empty: "throws", ...PUBLIC },
  { name: "getTextStyles", call: () => eventApi.getTextStyles(), method: "GET", path: "/api/client/public/text-styles", data: [{ styleId: "St1" }], empty: "throws", ...PUBLIC },
  {
    name: "startByodSession",
    call: () => eventApi.startByodSession("wedding 1"),
    method: "POST",
    path: "/api/client/public/events/wedding%201/sessions",
    body: { channel: "BYOD" },
    empty: "throws",
    ...PUBLIC,
  },
  // ── 참가자 ──
  { name: "getParticipantSession", call: () => eventApi.getParticipantSession("p-token"), method: "GET", path: "/api/client/participant/session", empty: "throws", ...PARTICIPANT },
  {
    name: "submitConsents",
    call: () => eventApi.submitConsents("p-token", "Ev/1", [{ code: "privacy", version: 2, decision: "AGREED" }]),
    method: "POST",
    path: "/api/client/participant/events/Ev%2F1/consents",
    body: { items: [{ code: "privacy", version: 2, decision: "AGREED" }] },
    data: { status: "READY" },
    empty: "throws",
    ...PARTICIPANT,
  },
  { name: "startCaptureRun", call: () => eventApi.startCaptureRun("p-token", "Ev/1"), method: "POST", path: "/api/client/participant/events/Ev%2F1/capture-runs", empty: "throws", ...PARTICIPANT },
  {
    name: "createCaptureUploadIntent",
    call: () => eventApi.createCaptureUploadIntent("p-token", "Ev/1", UPLOAD_INPUT),
    method: "POST",
    path: "/api/client/participant/events/Ev%2F1/upload-intents",
    body: { captureRunId: "Cr1", slotIndex: 2, contentType: "JPEG", fileSize: 12345 },
    empty: "throws",
    ...PARTICIPANT,
  },
  {
    name: "completeCaptureUpload",
    call: () => eventApi.completeCaptureUpload("p-token", "As/1"),
    method: "POST",
    path: "/api/client/participant/assets/As%2F1/complete",
    // 돌려줄 값을 요구하지 않는다 — data 없는 200 도 성공이다.
    empty: { value: undefined },
    ...PARTICIPANT,
  },
  {
    name: "submitEventCompose",
    call: () => eventApi.submitEventCompose("p-token", "Ev/1", COMPOSE_INPUT),
    method: "POST",
    path: "/api/client/participant/events/Ev%2F1/compose-jobs",
    body: { captureRunId: "Cr1", frameVersionId: 8, sourceAssetIds: ["A1", "A2", "A3", "A4"], idempotencyKey: "idem-1" },
    empty: "throws",
    ...PARTICIPANT,
  },
  {
    name: "submitEventCompose(자유 문구)",
    call: () => eventApi.submitEventCompose("p-token", "Ev1", { ...COMPOSE_INPUT, freeText: { text: "축하해요", styleId: "St1" } }),
    method: "POST",
    path: "/api/client/participant/events/Ev1/compose-jobs",
    body: {
      captureRunId: "Cr1",
      frameVersionId: 8,
      sourceAssetIds: ["A1", "A2", "A3", "A4"],
      idempotencyKey: "idem-1",
      freeText: { text: "축하해요", styleId: "St1" },
    },
    empty: "throws",
    ...PARTICIPANT,
  },
  {
    name: "previewFreeText",
    call: () => eventApi.previewFreeText("p-token", "Ev/1", PREVIEW_INPUT),
    method: "POST",
    path: "/api/client/participant/events/Ev%2F1/text-preview",
    body: { captureRunId: "Cr1", frameVersionId: 8, text: "축하해요", styleId: "St1" },
    empty: "throws",
    ...PARTICIPANT,
  },
  { name: "getParticipantDownload", call: () => eventApi.getParticipantDownload("p-token", 31), method: "POST", path: "/api/client/participant/compose-jobs/31/download", empty: "throws", ...PARTICIPANT },
  {
    name: "reissueResultAccess",
    call: () => eventApi.reissueResultAccess("p-token", 31),
    method: "POST",
    path: "/api/client/participant/compose-jobs/31/result-access",
    data: { resultToken: "r-token", resultExpiresAt: "2026-12-31T00:00:00Z" },
    empty: "throws",
    ...PARTICIPANT,
  },
  {
    name: "revokeResultAccess",
    call: () => eventApi.revokeResultAccess("p-token", 31),
    method: "POST",
    path: "/api/client/participant/compose-jobs/31/result-access/revoke",
    data: { revokedCount: 1 },
    empty: "throws",
    ...PARTICIPANT,
  },
  {
    name: "listParticipantResults",
    call: () => eventApi.listParticipantResults("p-token", "Ev/1"),
    method: "GET",
    path: "/api/client/participant/events/Ev%2F1/results",
    data: [{ jobId: 31 }],
    // 회원 API 의 목록(apiList)과 다르다 — 빈 응답을 빈 목록으로 눕히지 않고 끊는다.
    empty: "throws",
    ...PARTICIPANT,
  },
  // ── 부스 ──
  {
    name: "redeemBoothPairing",
    call: () => eventApi.redeemBoothPairing("123456"),
    method: "POST",
    path: "/api/client/public/booth-pairings/redeem",
    body: { code: "123456" },
    empty: "throws",
    ...PUBLIC,
  },
  { name: "getBoothMe", call: () => eventApi.getBoothMe("b-token"), method: "GET", path: "/api/client/booth/me", empty: "throws", ...BOOTH },
  { name: "startBoothGuest", call: () => eventApi.startBoothGuest("b-token"), method: "POST", path: "/api/client/booth/participant-sessions", empty: "throws", ...BOOTH },
  {
    name: "getBoothCurrentRun",
    call: () => eventApi.getBoothCurrentRun("b-token", 7),
    method: "GET",
    path: "/api/client/booth/capture-runs/current?version=7",
    empty: { value: undefined },
    ...BOOTH,
  },
  {
    name: "closeBoothRun",
    call: () => eventApi.closeBoothRun("b-token", "Cr/1", 3),
    method: "POST",
    path: "/api/client/booth/capture-runs/Cr%2F1/close",
    body: { stateVersion: 3 },
    empty: { value: undefined },
    ...BOOTH,
  },
  // ── 결과 수령 ──
  { name: "getResult", call: () => eventApi.getResult("r-token"), method: "GET", path: "/api/client/public/results", empty: "throws", ...RESULT },
  { name: "getResultDownload", call: () => eventApi.getResultDownload("r-token"), method: "POST", path: "/api/client/public/results/download", empty: "throws", ...RESULT },
];

describeRequestCases("행사 API 어댑터", cases, { credentials: "omit" });

describe("행사 API 어댑터 — 그 밖", () => {
  let recorder: ReturnType<typeof installFetchRecorder>;
  beforeEach(() => {
    recorder = installFetchRecorder();
  });
  afterEach(() => recorder.restore());

  it("캐시하지 않는다", async () => {
    recorder.respondData({ slug: "wedding" });

    await eventApi.getPublicEvent("wedding");

    expect(recorder.sent[0].cache).toBe("no-store");
  });

  // 참가자 세션 만료(401)는 참가 흐름이 직접 처리한다. 회원 재발급(/api/client/reissue)을 부르면
  // 참가자의 요청이 회원 refresh 쿠키를 건드린다.
  it("401 이어도 회원 재발급을 부르지 않고 그대로 올린다", async () => {
    recorder.respondError(401, "PART-001", "참가 세션 만료");

    await expect(eventApi.getParticipantSession("p-token")).rejects.toMatchObject({ status: 401, code: "PART-001" });

    expect(recorder.sent.map((request) => request.path)).toEqual(["/api/client/participant/session"]);
  });

  // 탈퇴요청 회원이 행사 화면에서 회원 복구 안내를 받으면 안 된다 — 상태 조회(/api/auth/status)를 하지 않는다.
  it("403 GEN-021 이어도 회원 상태를 조회하지 않는다", async () => {
    recorder.respondError(403, "GEN-021", "Access denied.");

    await expect(eventApi.getBoothMe("b-token")).rejects.toMatchObject({ status: 403, code: "GEN-021" });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(recorder.sent.map((request) => request.path)).toEqual(["/api/client/booth/me"]);
  });

  it.each([
    ["getPublicEvent", (signal: AbortSignal) => eventApi.getPublicEvent("wedding", signal)],
    ["getTextStyles", (signal: AbortSignal) => eventApi.getTextStyles(signal)],
    ["getParticipantSession", (signal: AbortSignal) => eventApi.getParticipantSession("p-token", signal)],
    ["previewFreeText", (signal: AbortSignal) => eventApi.previewFreeText("p-token", "Ev1", PREVIEW_INPUT, signal)],
    ["getBoothMe", (signal: AbortSignal) => eventApi.getBoothMe("b-token", signal)],
    ["getBoothCurrentRun", (signal: AbortSignal) => eventApi.getBoothCurrentRun("b-token", 0, signal)],
    ["getResult", (signal: AbortSignal) => eventApi.getResult("r-token", signal)],
  ])("%s — 호출부가 취소하면 fetch 가 끊기고 AbortError 가 그대로 올라온다", async (_name, call) => {
    // 전송 계층은 자기 상한용 signal 을 따로 만들어 fetch 에 건다. 함수가 signal 을 넘기지 않으면 이 fetch 는 영영 안 끝난다.
    recorder.restore();
    const original = global.fetch;
    let fetchSignal: AbortSignal | null | undefined;
    global.fetch = jest.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          fetchSignal = init?.signal;
          init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
        }),
    ) as unknown as typeof fetch;
    try {
      const controller = new AbortController();
      const pending = call(controller.signal);
      controller.abort();

      await expect(pending).rejects.toMatchObject({ name: "AbortError" });
      expect(fetchSignal?.aborted).toBe(true);
    } finally {
      global.fetch = original;
    }
  });
});
