/** @jest-environment node */

/**
 * Studio 멤버·초대·권한 API 어댑터가 보내는 요청과 돌려주는 값(tests/requestCases.ts).
 * 화면 테스트는 이 모듈을 목으로 바꾸므로 경로·본문은 여기서만 본다.
 */
import * as access from "@/lib/studio/accessApi";
import { describeRequestCases, installFetchRecorder, type RequestCase } from "@/tests/requestCases";

const cases: RequestCase[] = [
  {
    name: "inviteMember",
    call: () => access.inviteMember("Ws/1", "OPERATOR"),
    method: "POST",
    path: "/api/client/workspaces/Ws%2F1/invitations",
    body: { role: "OPERATOR" },
    empty: "throws",
  },
  { name: "listInvitations", call: () => access.listInvitations("Ws/1"), method: "GET", path: "/api/client/workspaces/Ws%2F1/invitations", data: [{ invitationId: "Iv1" }], empty: { value: [] } },
  {
    name: "revokeInvitation",
    call: () => access.revokeInvitation("Ws/1", "Iv 1"),
    method: "POST",
    path: "/api/client/workspaces/Ws%2F1/invitations/Iv%201/revoke",
    returns: undefined,
    empty: { value: undefined },
  },
  { name: "listMembers", call: () => access.listMembers("Ws/1"), method: "GET", path: "/api/client/workspaces/Ws%2F1/members", data: [{ userId: "U1" }], empty: { value: [] } },
  {
    name: "changeMemberRole",
    call: () => access.changeMemberRole("Ws/1", "U#1", "ADMIN"),
    method: "PATCH",
    path: "/api/client/workspaces/Ws%2F1/members/U%231",
    body: { role: "ADMIN" },
    empty: "throws",
  },
  {
    name: "removeMember",
    call: () => access.removeMember("Ws/1", "U#1"),
    method: "DELETE",
    path: "/api/client/workspaces/Ws%2F1/members/U%231",
    returns: undefined,
    empty: { value: undefined },
  },
  {
    name: "removeMember(나가기)",
    call: () => access.removeMember("Ws1", "me"),
    method: "DELETE",
    path: "/api/client/workspaces/Ws1/members/me",
    returns: undefined,
    empty: { value: undefined },
  },
  {
    name: "inviteEventCustomer(메모 있음)",
    call: () => access.inviteEventCustomer("Ev/1", ["VIEW_PHOTOS", "DOWNLOAD_PHOTOS"], "신랑 측"),
    method: "POST",
    path: "/api/client/events/Ev%2F1/invitations",
    body: { permissions: ["VIEW_PHOTOS", "DOWNLOAD_PHOTOS"], note: "신랑 측" },
    empty: "throws",
  },
  {
    name: "inviteEventCustomer(메모 없음 — note 키를 싣지 않는다)",
    call: () => access.inviteEventCustomer("Ev1", ["VIEW_PHOTOS"]),
    method: "POST",
    path: "/api/client/events/Ev1/invitations",
    body: { permissions: ["VIEW_PHOTOS"] },
    empty: "throws",
  },
  {
    name: "inviteEventCustomer(빈 메모 — note 키를 싣지 않는다)",
    call: () => access.inviteEventCustomer("Ev1", ["VIEW_PHOTOS"], ""),
    method: "POST",
    path: "/api/client/events/Ev1/invitations",
    body: { permissions: ["VIEW_PHOTOS"] },
    empty: "throws",
  },
  { name: "listEventGrants", call: () => access.listEventGrants("Ev/1"), method: "GET", path: "/api/client/events/Ev%2F1/grants", data: [{ grantId: 7 }], empty: { value: [] } },
  {
    name: "updateEventGrant",
    call: () => access.updateEventGrant("Ev/1", 7, ["DELETE_PHOTOS"]),
    method: "PATCH",
    path: "/api/client/events/Ev%2F1/grants/7",
    body: { permissions: ["DELETE_PHOTOS"] },
    empty: "throws",
  },
  {
    name: "removeEventGrant",
    call: () => access.removeEventGrant("Ev/1", 7),
    method: "DELETE",
    path: "/api/client/events/Ev%2F1/grants/7",
    returns: undefined,
    empty: { value: undefined },
  },
  {
    name: "assignEventOperator",
    call: () => access.assignEventOperator("Ev/1", "U#1", ["MANAGE_BOOTH"]),
    method: "PUT",
    path: "/api/client/events/Ev%2F1/operators/U%231",
    body: { operations: ["MANAGE_BOOTH"] },
    empty: "throws",
  },
  {
    name: "assignEventOperator(빈 목록도 그대로 보낸다)",
    call: () => access.assignEventOperator("Ev1", "U1", []),
    method: "PUT",
    path: "/api/client/events/Ev1/operators/U1",
    body: { operations: [] },
    empty: "throws",
  },
  { name: "listMyEvents", call: () => access.listMyEvents(), method: "GET", path: "/api/client/me/events", data: [{ eventId: "Ev1" }], empty: { value: [] } },
  {
    name: "previewInvitation",
    call: () => access.previewInvitation("tok/en+1"),
    method: "POST",
    // 토큰은 주소가 아니라 본문으로 간다.
    path: "/api/client/invitations/preview",
    body: { token: "tok/en+1" },
    empty: "throws",
  },
  {
    name: "acceptInvitation",
    call: () => access.acceptInvitation("tok/en+1"),
    method: "POST",
    path: "/api/client/invitations/accept",
    body: { token: "tok/en+1" },
    empty: "throws",
  },
  {
    name: "listWorkspaceAuditLogs(첫 쪽)",
    call: () => access.listWorkspaceAuditLogs("Ws/1", null),
    method: "GET",
    path: "/api/client/workspaces/Ws%2F1/audit-logs",
    data: { items: [{ id: 1 }], nextCursor: "c2" },
    empty: { value: { items: [] } },
  },
  {
    name: "listWorkspaceAuditLogs(다음 쪽)",
    call: () => access.listWorkspaceAuditLogs("Ws1", "a/b=="),
    method: "GET",
    path: "/api/client/workspaces/Ws1/audit-logs?cursor=a%2Fb%3D%3D",
    data: { items: [] },
    empty: { value: { items: [] } },
  },
];

describeRequestCases("Studio 접근 API 어댑터", cases, { credentials: "include" });

describe("inviteLink", () => {
  it("토큰을 해시에 싣는다 — 서버로 가는 주소에 남지 않는다", () => {
    expect(access.inviteLink("https://www.harucut.com", "abc.DEF-1")).toBe("https://www.harucut.com/invite#abc.DEF-1");
  });
});

describe("빈 문자열 커서", () => {
  it("listWorkspaceAuditLogs 는 빈 커서를 첫 쪽으로 본다", async () => {
    const recorder = installFetchRecorder();
    try {
      recorder.respondData({ items: [] });
      await access.listWorkspaceAuditLogs("Ws1", "");
      expect(recorder.sent[0].path).toBe("/api/client/workspaces/Ws1/audit-logs");
    } finally {
      recorder.restore();
    }
  });
});
