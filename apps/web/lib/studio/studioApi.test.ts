/** @jest-environment node */

/**
 * Studio 공간·행사·프레임 발행·부스 기기 API 어댑터가 보내는 요청과 돌려주는 값(tests/requestCases.ts).
 */
import * as studio from "@/lib/studio/studioApi";
import { getEventUsage } from "@/lib/studio/usageApi";
import { ApiRequestError } from "@/lib/clientApi";
import { describeRequestCases, installFetchRecorder, type RequestCase } from "@/tests/requestCases";

const SETTINGS = { name: "결혼식", slug: "wedding", byodEnabled: true };

const cases: RequestCase[] = [
  { name: "listWorkspaces", call: () => studio.listWorkspaces(), method: "GET", path: "/api/client/workspaces", data: [{ workspaceId: "Ws1" }], empty: { value: [] } },
  { name: "createWorkspace", call: () => studio.createWorkspace("가을 기획"), method: "POST", path: "/api/client/workspaces", body: { name: "가을 기획" }, empty: "throws" },
  { name: "listEvents", call: () => studio.listEvents("Ws/1"), method: "GET", path: "/api/client/workspaces/Ws%2F1/events", data: [{ eventId: "Ev1" }], empty: { value: [] } },
  {
    name: "createEvent",
    call: () => studio.createEvent("Ws/1", SETTINGS),
    method: "POST",
    path: "/api/client/workspaces/Ws%2F1/events",
    // 설정을 감싸지 않고 본문 최상위로 보낸다.
    body: { name: "결혼식", slug: "wedding", byodEnabled: true },
    empty: "throws",
  },
  { name: "getEvent", call: () => studio.getEvent("Ev/1"), method: "GET", path: "/api/client/events/Ev%2F1", data: { eventId: "Ev/1" }, empty: "throws" },
  {
    name: "updateEventSettings",
    call: () => studio.updateEventSettings("Ev/1", 4, SETTINGS),
    method: "PATCH",
    path: "/api/client/events/Ev%2F1",
    // 고칠 때는 낙관적 잠금 버전과 함께 settings 로 감싼다(만들 때와 모양이 다르다).
    body: { settingsVersion: 4, settings: { name: "결혼식", slug: "wedding", byodEnabled: true } },
    empty: "throws",
  },
  ...(["publish", "pause", "resume", "close-capture"] as const).map(
    (action): RequestCase => ({
      name: `runEventAction(${action})`,
      call: () => studio.runEventAction("Ev/1", action),
      method: "POST",
      path: `/api/client/events/Ev%2F1/${action}`,
      empty: "throws",
    }),
  ),
  { name: "listWorkspaceFrames", call: () => studio.listWorkspaceFrames("Ws/1"), method: "GET", path: "/api/client/workspaces/Ws%2F1/frames", data: [{ frameId: 1 }], empty: { value: [] } },
  {
    name: "listPickableFrameVersions",
    call: () => studio.listPickableFrameVersions("Ws/1"),
    method: "GET",
    path: "/api/client/workspaces/Ws%2F1/frame-versions",
    data: [{ frameVersionId: 1 }],
    empty: { value: [] },
  },
  { name: "listFrameVersions", call: () => studio.listFrameVersions(5), method: "GET", path: "/api/client/user/frame/5/versions", data: [{ versionNo: 1 }], empty: { value: [] } },
  {
    name: "revokeFrameVersion",
    call: () => studio.revokeFrameVersion(5, 2, "오탈자"),
    method: "POST",
    path: "/api/client/user/frame/5/versions/2/revoke",
    body: { reason: "오탈자" },
    returns: undefined,
    empty: { value: undefined },
  },
  {
    name: "restoreFrameVersion",
    call: () => studio.restoreFrameVersion(5, 2),
    method: "POST",
    path: "/api/client/user/frame/5/versions/2/restore",
    returns: undefined,
    empty: { value: undefined },
  },
  { name: "publishFrameVersion", call: () => studio.publishFrameVersion(5), method: "POST", path: "/api/client/user/frame/5/versions", empty: "throws" },
  { name: "listBoothDevices", call: () => studio.listBoothDevices("Ev/1"), method: "GET", path: "/api/client/events/Ev%2F1/booth-devices", data: [{ deviceId: "Bd1" }], empty: { value: [] } },
  {
    name: "createBoothDevice",
    call: () => studio.createBoothDevice("Ev/1", "입구 부스"),
    method: "POST",
    path: "/api/client/events/Ev%2F1/booth-devices",
    body: { name: "입구 부스" },
    empty: "throws",
  },
  { name: "reissuePairingCode", call: () => studio.reissuePairingCode("Bd/1"), method: "POST", path: "/api/client/booth-devices/Bd%2F1/pairing-codes", empty: "throws" },
  { name: "revokeBoothDevice", call: () => studio.revokeBoothDevice("Bd/1"), method: "POST", path: "/api/client/booth-devices/Bd%2F1/revoke", empty: "throws" },
  { name: "getEventUsage", call: () => getEventUsage("Ev/1"), method: "GET", path: "/api/client/events/Ev%2F1/usage", data: { used: 3 }, empty: "throws" },
];

describeRequestCases("Studio API 어댑터", cases, { credentials: "include" });

describe("Studio API 어댑터 — 그 밖", () => {
  let recorder: ReturnType<typeof installFetchRecorder>;
  beforeEach(() => {
    recorder = installFetchRecorder();
  });
  afterEach(() => recorder.restore());

  it.each([
    ["reissuePairingCode", (signal: AbortSignal) => studio.reissuePairingCode("Bd1", signal)],
    ["revokeBoothDevice", (signal: AbortSignal) => studio.revokeBoothDevice("Bd1", signal)],
  ])("%s 는 넘겨받은 signal 을 fetch 까지 잇는다", async (_name, call) => {
    recorder.respondData({ deviceId: "Bd1" });
    const controller = new AbortController();

    await call(controller.signal);

    expect(recorder.sent[0].signal).toBe(controller.signal);
  });

  // 화면은 이 두 함수로 실제 거절 응답을 읽는다. 오류 객체를 손으로 지어 넣은 테스트만으로는
  // 어댑터가 응답 본문을 오류에 싣는지 알 수 없다.
  it("저장이 버전 충돌(409 EVENT-005)로 거절되면 실제 오류에서 서버의 현재 버전을 꺼낸다", async () => {
    recorder.respondError(409, "EVENT-005", "버전 충돌", { currentSettingsVersion: 9 });

    const error = await studio.updateEventSettings("Ev1", 4, SETTINGS).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(ApiRequestError);
    expect((error as ApiRequestError).code).toBe("EVENT-005");
    expect(studio.conflictSettingsVersion(error)).toBe(9);
  });

  it("게시가 검증 위반(400 EVENT-003)으로 거절되면 실제 오류에서 위반 목록을 꺼낸다", async () => {
    recorder.respondError(400, "EVENT-003", "게시 불가", {
      violations: [{ field: "slug", reason: "REQUIRED" }, { field: 3 }, null],
    });

    const error = await studio.runEventAction("Ev1", "publish").catch((reason: unknown) => reason);

    expect((error as ApiRequestError).code).toBe("EVENT-003");
    expect(studio.publishViolations(error)).toEqual([{ field: "slug", reason: "REQUIRED" }]);
  });

  it("거절 응답에 값이 없으면 버전은 null, 위반은 빈 목록이다", async () => {
    recorder.respondError(409, "EVENT-005", "버전 충돌");

    const error = await studio.updateEventSettings("Ev1", 4, SETTINGS).catch((reason: unknown) => reason);

    expect(studio.conflictSettingsVersion(error)).toBeNull();
    expect(studio.publishViolations(error)).toEqual([]);
  });
});
