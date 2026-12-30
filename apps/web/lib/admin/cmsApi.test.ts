/** @jest-environment node */

/**
 * CMS(플랫폼 관리자) API 어댑터가 보내는 요청과 돌려주는 값.
 * 화면 테스트는 이 모듈을 통째로 목으로 바꾸므로 경로·본문은 여기서만 본다(tests/requestCases.ts).
 */
import * as cms from "@/lib/admin/cmsApi";
import { describeRequestCases, installFetchRecorder, type RequestCase } from "@/tests/requestCases";

const CONTRACT = {
  workspaceId: "Ws1",
  contractorName: "가을 기획",
  scope: "WORKSPACE" as const,
  startsAt: "2026-12-01T00:00:00+09:00",
  endsAt: "2026-12-31T23:59:59+09:00",
  entitlement: { composeQuota: 500 },
};

const GRANT = {
  workspaceId: "Ws1",
  eventId: "Ev1",
  grantorNote: "시범 운영",
  validFrom: "2026-12-01T00:00:00+09:00",
  validTo: "2026-12-31T23:59:59+09:00",
  terms: { composeQuota: 100 },
};

const cases: RequestCase[] = [
  { name: "listInquiries", call: () => cms.listInquiries(), method: "GET", path: "/api/client/admin/inquiries", data: [{ inquiryId: "In1" }], empty: { value: [] } },
  {
    name: "updateInquiry",
    call: () => cms.updateInquiry("In/1", { status: "CONTACTED", assigneeNote: "전화함" }),
    method: "PATCH",
    path: "/api/client/admin/inquiries/In%2F1",
    body: { status: "CONTACTED", assigneeNote: "전화함" },
    empty: "throws",
  },
  { name: "listContracts", call: () => cms.listContracts(), method: "GET", path: "/api/client/admin/contracts", data: [{ contractId: "Co1" }], empty: { value: [] } },
  { name: "createContract", call: () => cms.createContract(CONTRACT), method: "POST", path: "/api/client/admin/contracts", body: CONTRACT, empty: "throws" },
  {
    name: "changeContractStatus",
    call: () => cms.changeContractStatus("Co 1", "ACTIVE"),
    method: "PATCH",
    path: "/api/client/admin/contracts/Co%201",
    body: { status: "ACTIVE" },
    empty: "throws",
  },
  {
    name: "verifyContractPayment",
    call: () => cms.verifyContractPayment("Co 1"),
    method: "POST",
    path: "/api/client/admin/contracts/Co%201/payment-verification",
    empty: "throws",
  },
  { name: "listEntitlements", call: () => cms.listEntitlements(), method: "GET", path: "/api/client/admin/entitlements", data: [{ entitlementId: "En1" }], empty: { value: [] } },
  { name: "grantEntitlement", call: () => cms.grantEntitlement(GRANT), method: "POST", path: "/api/client/admin/entitlements", body: GRANT, empty: "throws" },
  {
    name: "getEntitlementImpact",
    call: () => cms.getEntitlementImpact("En#1"),
    method: "GET",
    path: "/api/client/admin/entitlements/En%231/impact",
    data: { liveEvents: ["Ev1"], openReservations: 2 },
    empty: "throws",
  },
  {
    name: "revokeEntitlement",
    call: () => cms.revokeEntitlement("En#1", "계약 종료"),
    method: "POST",
    path: "/api/client/admin/entitlements/En%231/revoke",
    body: { reason: "계약 종료" },
    empty: "throws",
  },
  {
    name: "allocateEntitlement",
    call: () => cms.allocateEntitlement("En#1", "Ev1", 30),
    method: "POST",
    path: "/api/client/admin/entitlements/En%231/allocations",
    body: { eventId: "Ev1", composeQuota: 30 },
    empty: "throws",
  },
  {
    name: "resizeAllocation",
    call: () => cms.resizeAllocation("En#2", 45),
    method: "PATCH",
    path: "/api/client/admin/entitlements/En%232",
    body: { composeQuota: 45 },
    empty: "throws",
  },
  {
    name: "searchWorkspaces",
    call: () => cms.searchWorkspaces("가을 & 행사"),
    method: "GET",
    path: "/api/client/admin/workspaces?query=%EA%B0%80%EC%9D%84%20%26%20%ED%96%89%EC%82%AC",
    data: [{ workspaceId: "Ws1" }],
    empty: { value: [] },
  },
  {
    name: "setWorkspaceKind",
    call: () => cms.setWorkspaceKind("Ws/1", "ENTERPRISE", "계약 체결"),
    method: "PATCH",
    path: "/api/client/admin/workspaces/Ws%2F1/kind",
    body: { kind: "ENTERPRISE", reason: "계약 체결" },
    data: { workspaceId: "Ws/1", kind: "ENTERPRISE" },
    empty: "throws",
  },
  {
    name: "searchEvents",
    call: () => cms.searchEvents("a b"),
    method: "GET",
    path: "/api/client/admin/events?query=a%20b",
    data: [{ eventId: "Ev1" }],
    empty: { value: [] },
  },
  { name: "listSystemFrames", call: () => cms.listSystemFrames(), method: "GET", path: "/api/client/admin/frames", data: [{ frameId: 3 }], empty: { value: [] } },
  { name: "publishSystemFrame", call: () => cms.publishSystemFrame(3), method: "POST", path: "/api/client/admin/frames/3/versions", empty: "throws" },
  { name: "listSystemFrameVersions", call: () => cms.listSystemFrameVersions(3), method: "GET", path: "/api/client/admin/frames/3/versions", data: [{ versionNo: 1 }], empty: { value: [] } },
  {
    name: "revokeSystemFrameVersion",
    call: () => cms.revokeSystemFrameVersion(17, "오탈자"),
    method: "POST",
    path: "/api/client/admin/frame-versions/17/revoke",
    body: { reason: "오탈자" },
    returns: undefined,
    empty: { value: undefined },
  },
  {
    name: "restoreSystemFrameVersion",
    call: () => cms.restoreSystemFrameVersion(17),
    method: "POST",
    path: "/api/client/admin/frame-versions/17/restore",
    returns: undefined,
    empty: { value: undefined },
  },
  {
    name: "searchUsers",
    call: () => cms.searchUsers("a+b@example.com"),
    method: "GET",
    // URLSearchParams 인코딩 — `+` 는 %2B, `@` 는 %40.
    path: "/api/client/admin/users?email=a%2Bb%40example.com",
    data: [{ userId: "U1" }],
    empty: { value: [] },
  },
  {
    name: "blockUser",
    call: () => cms.blockUser("U/1", "약관 위반"),
    method: "POST",
    path: "/api/client/admin/users/U%2F1/block",
    body: { reason: "약관 위반" },
    data: { userId: "U/1", userStatus: "BLOCKED" },
    empty: "throws",
  },
  {
    name: "unblockUser",
    call: () => cms.unblockUser("U/1", "소명 확인"),
    method: "POST",
    path: "/api/client/admin/users/U%2F1/unblock",
    body: { reason: "소명 확인" },
    data: { userId: "U/1", userStatus: "ACTIVE" },
    empty: "throws",
  },
  {
    name: "listAuditLogs(첫 쪽)",
    call: () => cms.listAuditLogs(null),
    method: "GET",
    path: "/api/client/admin/audit-logs",
    data: { items: [{ id: 1 }], nextCursor: "c2" },
    empty: { value: { items: [] } },
  },
  {
    name: "listAuditLogs(다음 쪽)",
    call: () => cms.listAuditLogs("a/b=="),
    method: "GET",
    path: "/api/client/admin/audit-logs?cursor=a%2Fb%3D%3D",
    data: { items: [] },
    empty: { value: { items: [] } },
  },
];

describeRequestCases("CMS API 어댑터", cases, { credentials: "include" });

describe("CMS API 어댑터 — 취소 신호", () => {
  let recorder: ReturnType<typeof installFetchRecorder>;
  beforeEach(() => {
    recorder = installFetchRecorder();
  });
  afterEach(() => recorder.restore());

  it.each([
    ["changeContractStatus", (signal: AbortSignal) => cms.changeContractStatus("Co1", "ENDED", signal)],
    ["verifyContractPayment", (signal: AbortSignal) => cms.verifyContractPayment("Co1", signal)],
  ])("%s 는 넘겨받은 signal 을 fetch 까지 잇는다", async (_name, call) => {
    recorder.respondData({ contractId: "Co1" });
    const controller = new AbortController();

    await call(controller.signal);

    expect(recorder.sent[0].signal).toBe(controller.signal);
  });
});
