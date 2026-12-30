/** @jest-environment node */

/**
 * Studio 사진함·묶음 내려받기 API 어댑터가 보내는 요청과 돌려주는 값(tests/requestCases.ts).
 */
import * as photos from "@/lib/studio/photosApi";
import { ApiRequestError } from "@/lib/clientApi";
import { describeRequestCases, installFetchRecorder, type RequestCase } from "@/tests/requestCases";

const PROJECT = { kind: "project", projectId: "Pr/1" } as const;
const WORKSPACE = { kind: "workspace", workspaceId: "Ws/1" } as const;

const cases: RequestCase[] = [
  {
    name: "listEventPhotos(조건 없음 — 한 쪽 30장)",
    call: () => photos.listEventPhotos("Ev/1", {}),
    method: "GET",
    path: "/api/client/events/Ev%2F1/photos?limit=30",
    data: { items: [{ photoId: 1 }], nextCursor: "c2" },
    empty: { value: { items: [] } },
  },
  {
    name: "listEventPhotos(조건 전부 + 커서)",
    call: () =>
      photos.listEventPhotos(
        "Ev1",
        { status: "COMPLETED", channel: "BOOTH", from: "2026-12-01T00:00:00+09:00", to: "2026-12-02T00:00:00+09:00", frameVersionId: 12 } as never,
        "a/b==",
      ),
    method: "GET",
    // 순서: limit, cursor, status, channel, from, to, frameVersionId. `+09:00` 의 + 는 %2B 여야 한다(그대로면 공백이 된다).
    path:
      "/api/client/events/Ev1/photos?limit=30&cursor=a%2Fb%3D%3D&status=COMPLETED&channel=BOOTH" +
      "&from=2026-12-01T00%3A00%3A00%2B09%3A00&to=2026-12-02T00%3A00%3A00%2B09%3A00&frameVersionId=12",
    data: { items: [] },
    empty: { value: { items: [] } },
  },
  {
    name: "listEventPhotos(빈 커서·null 커서는 싣지 않는다)",
    call: () => photos.listEventPhotos("Ev1", { channel: "BYOD" } as never, null),
    method: "GET",
    path: "/api/client/events/Ev1/photos?limit=30&channel=BYOD",
    data: { items: [] },
    empty: { value: { items: [] } },
  },
  {
    name: "revokeEventPhotoResultAccess",
    call: () => photos.revokeEventPhotoResultAccess("Ev/1", 9, "잘못 전달"),
    method: "POST",
    path: "/api/client/events/Ev%2F1/photos/9/result-access/revoke",
    body: { reason: "잘못 전달" },
    data: { revokedCount: 2 },
    empty: "throws",
  },
  {
    name: "getEventPhotoDownload",
    call: () => photos.getEventPhotoDownload("Ev/1", 9),
    method: "POST",
    path: "/api/client/events/Ev%2F1/photos/9/download",
    data: { url: "https://cdn.example.com/a.jpg" },
    empty: "throws",
  },
  {
    name: "deleteEventPhoto",
    call: () => photos.deleteEventPhoto("Ev/1", 9),
    method: "DELETE",
    path: "/api/client/events/Ev%2F1/photos/9",
    returns: undefined,
    empty: { value: undefined },
  },
  {
    name: "cloneEvent",
    call: () => photos.cloneEvent("Ev/1", "결혼식 복사본", "wedding-2"),
    method: "POST",
    path: "/api/client/events/Ev%2F1/clone",
    body: { name: "결혼식 복사본", slug: "wedding-2" },
    empty: "throws",
  },
  {
    name: "createPhotoExport(고른 사진)",
    call: () => photos.createPhotoExport("Ev/1", { photoIds: [1, 2, 3] }),
    method: "POST",
    path: "/api/client/events/Ev%2F1/exports",
    body: { photoIds: [1, 2, 3] },
    empty: "throws",
  },
  {
    name: "createPhotoExport(조건)",
    call: () => photos.createPhotoExport("Ev1", { filter: { channel: "BYOD", frameVersionId: 4 } as never }),
    method: "POST",
    path: "/api/client/events/Ev1/exports",
    body: { filter: { channel: "BYOD", frameVersionId: 4 } },
    empty: "throws",
  },
  { name: "listPhotoExports", call: () => photos.listPhotoExports("Ev/1"), method: "GET", path: "/api/client/events/Ev%2F1/exports", data: [{ exportId: "Ex1" }], empty: { value: [] } },
  {
    name: "getPhotoExportDownload",
    call: () => photos.getPhotoExportDownload("Ev/1", "Ex 1"),
    method: "POST",
    path: "/api/client/events/Ev%2F1/exports/Ex%201/download",
    data: { url: "https://cdn.example.com/a.zip" },
    empty: "throws",
  },
  {
    name: "createMultiExport(프로젝트)",
    call: () => photos.createMultiExport(PROJECT, ["Ev1", "Ev2"]),
    method: "POST",
    path: "/api/client/projects/Pr%2F1/exports",
    body: { eventIds: ["Ev1", "Ev2"] },
    empty: "throws",
  },
  {
    name: "createMultiExport(공간)",
    call: () => photos.createMultiExport(WORKSPACE, ["Ev1"]),
    method: "POST",
    path: "/api/client/workspaces/Ws%2F1/exports",
    body: { eventIds: ["Ev1"] },
    empty: "throws",
  },
  { name: "listMultiExports(프로젝트)", call: () => photos.listMultiExports(PROJECT), method: "GET", path: "/api/client/projects/Pr%2F1/exports", data: [{ exportId: "Ex1" }], empty: { value: [] } },
  { name: "listMultiExports(공간)", call: () => photos.listMultiExports(WORKSPACE), method: "GET", path: "/api/client/workspaces/Ws%2F1/exports", data: [{ exportId: "Ex1" }], empty: { value: [] } },
  {
    name: "getMultiExportDownload(프로젝트)",
    call: () => photos.getMultiExportDownload(PROJECT, "Ex 1"),
    method: "POST",
    path: "/api/client/projects/Pr%2F1/exports/Ex%201/download",
    data: { url: "https://cdn.example.com/a.zip" },
    empty: "throws",
  },
  {
    name: "getMultiExportDownload(공간)",
    call: () => photos.getMultiExportDownload(WORKSPACE, "Ex 1"),
    method: "POST",
    path: "/api/client/workspaces/Ws%2F1/exports/Ex%201/download",
    data: { url: "https://cdn.example.com/a.zip" },
    empty: "throws",
  },
];

describeRequestCases("Studio 사진 API 어댑터", cases, { credentials: "include" });

describe("Studio 사진 API 어댑터 — 그 밖", () => {
  let recorder: ReturnType<typeof installFetchRecorder>;
  beforeEach(() => {
    recorder = installFetchRecorder();
  });
  afterEach(() => recorder.restore());

  it("deleteEventPhoto 는 넘겨받은 signal 을 fetch 까지 잇는다", async () => {
    recorder.respondData();
    const controller = new AbortController();

    await photos.deleteEventPhoto("Ev1", 9, controller.signal);

    expect(recorder.sent[0].signal).toBe(controller.signal);
  });

  // 서버가 거절 응답에 실어 준 「막힌 행사」 목록을 실제 오류 객체에서 꺼낼 수 있어야 한다.
  it("묶음 만들기가 거절되면 blockedExportEventIds 가 실제 오류에서 행사 목록을 꺼낸다", async () => {
    recorder.respondError(403, "EXPORT-003", "권한 없음", { eventIds: ["Ev2", 7, "Ev5"] });

    const error = await photos.createMultiExport(PROJECT, ["Ev1", "Ev2", "Ev5"]).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(ApiRequestError);
    expect(photos.blockedExportEventIds(error)).toEqual(["Ev2", "Ev5"]);
  });

  it.each([
    ["data 가 없는 오류", new ApiRequestError({ status: 403, code: "X" })],
    ["eventIds 가 배열이 아님", { data: { data: { eventIds: "Ev1" } } }],
    ["오류 모양이 아님", {}],
  ])("blockedExportEventIds — %s 이면 빈 목록", (_name, error) => {
    expect(photos.blockedExportEventIds(error)).toEqual([]);
  });
});
