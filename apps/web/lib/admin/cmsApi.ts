import type {
  ApiEnvelope,
  EntitlementScope,
  EventStatus,
  FrameVersionState,
  PublishedFrameVersion,
  RemoteFrameType,
  WorkspaceKind,
  WorkspaceType,
} from "@/lib/api-types";
import { apiData, apiList } from "@/lib/apiEnvelope";
import { clientApi } from "@/lib/clientApi";
import type { AuditLogPage } from "@/components/audit/AuditLogList";
import type { InquiryRequest } from "@/lib/inquiryApi";
import type { EntitlementFeature } from "@/lib/studio/usageApi";

export type { EntitlementScope, WorkspaceKind } from "@/lib/api-types";

/**
 * 하루컷 플랫폼 CMS(ADR-0008 §6-1, R5 10절). 문의 → 계약 → 이용권으로 잇는 운영 도구다.
 * 플랫폼 ADMIN 만 쓴다 — 백엔드가 /api/admin/** 전체에 ADMIN 을 요구한다. 고객 Studio 의 공간 관리자 역할과 다르다.
 */
export type InquiryStatus = "NEW" | "CONTACTED" | "QUOTED" | "WON" | "LOST";

export type Inquiry = {
  inquiryId: string;
  contactName: string;
  email: string;
  phone?: string | null;
  organizerType: InquiryRequest["organizerType"];
  /** 서버가 이어 붙인 문자열(예: "BYOD,BOOTH"). */
  channels: string;
  expectedDate?: string | null;
  expectedCount?: number | null;
  message: string;
  status: InquiryStatus;
  assigneeNote?: string | null;
  createdAt: string;
};

export type EntitlementTerms = {
  composeQuota: number;
  retentionDays?: number;
  maxBoothDevices?: number;
  maxLiveEvents?: number;
  features?: EntitlementFeature[];
};

export type ContractStatus = "DRAFT" | "ACTIVE" | "ENDED" | "CANCELLED";

export type PaymentEvidence = { kind: "PORTONE" | "BANK_TRANSFER" | "OTHER"; reference: string };

type ContractRequest = {
  workspaceId: string;
  contractorName: string;
  scope: EntitlementScope;
  eventIds?: string[];
  amount?: number;
  currency?: string;
  startsAt: string;
  endsAt: string;
  paymentEvidence?: PaymentEvidence;
  entitlement: EntitlementTerms;
};

export type Contract = ContractRequest & {
  contractId: string;
  /** 공간 이름. 서버가 아직 안 주면 비어 있고, 화면은 ID 를 쓴다. */
  workspaceName?: string | null;
  status: ContractStatus;
  createdAt: string;
  /** 결제 근거(PORTONE)를 PortOne 조회로 대조해 확인한 시각. 없으면 아직 확인 전. */
  paymentVerifiedAt?: string | null;
};

/** 계약 대상 찾기 — 조직 공간만 나온다(개인 공간은 계약 대상이 아니다). 최신순 최대 20건. */
export type AdminWorkspaceItem = {
  workspaceId: string;
  name: string;
  type: WorkspaceType;
  /** 업체(ENTERPRISE) 공간이면 멤버가 사진을 받지 않는다. 개인 공간은 늘 HOST. 옛 서버면 키가 없다. */
  kind?: WorkspaceKind;
  ownerEmails: string[];
  createdAt: string;
};

export type AdminEventItem = {
  eventId: string;
  slug: string;
  name: string;
  status: EventStatus;
  workspaceId: string;
  workspaceName: string;
  createdAt: string;
};

/** 검색어는 두 글자 이상이어야 한다(아니면 400 GEN-002). */
export const ADMIN_SEARCH_MIN = 2;

export type Entitlement = {
  entitlementId: string;
  scope: EntitlementScope;
  workspaceId: string;
  /** 공간 이름. 서버가 아직 안 주면 비어 있고, 화면은 ID 를 쓴다. */
  workspaceName?: string | null;
  eventId?: string | null;
  source: "CONTRACT" | "MANUAL";
  contractId?: string | null;
  status: "ACTIVE" | "REVOKED";
  terms: EntitlementTerms;
  used: number;
  reserved: number;
  validFrom: string;
  validTo: string;
  grantorNote?: string | null;
  revokeReason?: string | null;
  /** 행사 배분(ADR-0009 §5)이면 부모(기업 총량) 이용권. 기간·기능·조건은 부모를 따른다. */
  parentEntitlementId?: string | null;
  /** 부모일 때 활성 배분 합. 남은 배분 가능량 = terms.composeQuota − allocatedQuota. */
  allocatedQuota?: number | null;
};

type ManualGrantRequest = {
  workspaceId: string;
  /** 있으면 행사 범위. */
  eventId?: string;
  grantorNote: string;
  validFrom: string;
  validTo: string;
  terms: EntitlementTerms;
};

export type EntitlementImpact = { liveEvents: string[]; openReservations: number };


export async function listInquiries(): Promise<Inquiry[]> {
  return apiList<Inquiry>(clientApi.get(`/api/client/admin/inquiries`));
}

export async function updateInquiry(
  inquiryId: string,
  patch: { status?: InquiryStatus; assigneeNote?: string },
): Promise<Inquiry> {
  return apiData<Inquiry>("문의", clientApi.patch(`/api/client/admin/inquiries/${encodeURIComponent(inquiryId)}`, patch));
}

export async function listContracts(): Promise<Contract[]> {
  return apiList<Contract>(clientApi.get(`/api/client/admin/contracts`));
}

export async function createContract(contract: ContractRequest): Promise<Contract> {
  return apiData<Contract>("계약", clientApi.post(`/api/client/admin/contracts`, contract));
}

/** DRAFT→ACTIVE(이용권 생성)·CANCELLED, ACTIVE→ENDED·CANCELLED. 나머지는 409 ENT-003. */
export async function changeContractStatus(
  contractId: string,
  status: ContractStatus,
  signal?: AbortSignal,
): Promise<Contract> {
  return apiData<Contract>("계약", clientApi.patch(
    `/api/client/admin/contracts/${encodeURIComponent(contractId)}`,
    { status },
    { signal },
  ));
}

/**
 * PORTONE 근거를 PortOne 조회로 다시 대조한다(웹훅이 근거 등록보다 먼저 와서 확인되지 않은 계약용).
 * 맞으면 paymentVerifiedAt 이 채워진 계약. 근거 없음·연동 꺼짐·불일치는 400 GEN-002. 실연동 미확인.
 */
export async function verifyContractPayment(contractId: string, signal?: AbortSignal): Promise<Contract> {
  return apiData<Contract>("계약", clientApi.post(
    `/api/client/admin/contracts/${encodeURIComponent(contractId)}/payment-verification`,
    undefined,
    { signal },
  ));
}

export async function listEntitlements(): Promise<Entitlement[]> {
  return apiList<Entitlement>(clientApi.get(`/api/client/admin/entitlements`));
}

export async function grantEntitlement(grant: ManualGrantRequest): Promise<Entitlement> {
  return apiData<Entitlement>("이용권", clientApi.post(`/api/client/admin/entitlements`, grant));
}

export async function getEntitlementImpact(entitlementId: string): Promise<EntitlementImpact> {
  return apiData<EntitlementImpact>("회수 영향", clientApi.get(
    `/api/client/admin/entitlements/${encodeURIComponent(entitlementId)}/impact`,
  ));
}

export async function revokeEntitlement(entitlementId: string, reason: string): Promise<Entitlement> {
  return apiData<Entitlement>("이용권", clientApi.post(
    `/api/client/admin/entitlements/${encodeURIComponent(entitlementId)}/revoke`,
    { reason },
  ));
}

/** 기업 총량(공간 범위)에서 행사 하나에 배분. 같은 공간의 행사만, 같은 행사엔 활성 배분 하나. 합이 넘으면 409 ENT-005. */
export async function allocateEntitlement(parentId: string, eventId: string, composeQuota: number): Promise<Entitlement> {
  return apiData<Entitlement>("배분", clientApi.post(
    `/api/client/admin/entitlements/${encodeURIComponent(parentId)}/allocations`,
    { eventId, composeQuota },
  ));
}

/** 배분량 바꾸기 — 늘리면 합 검사(ENT-005), 이미 사용·예약한 양 아래로 줄이면 ENT-006. */
export async function resizeAllocation(childId: string, composeQuota: number): Promise<Entitlement> {
  return apiData<Entitlement>("배분", clientApi.patch(
    `/api/client/admin/entitlements/${encodeURIComponent(childId)}`,
    { composeQuota },
  ));
}

export async function searchWorkspaces(query: string): Promise<AdminWorkspaceItem[]> {
  return apiList<AdminWorkspaceItem>(clientApi.get(
    `/api/client/admin/workspaces?query=${encodeURIComponent(query)}`,
  ));
}

/** 공간을 업체(ENTERPRISE)·주최자(HOST)로 바꾼다. 조직 공간만 된다. 사유는 감사 로그에 남는다. */
export async function setWorkspaceKind(
  workspaceId: string,
  kind: WorkspaceKind,
  reason: string,
): Promise<{ workspaceId: string; kind: WorkspaceKind }> {
  return apiData<{ workspaceId: string; kind: WorkspaceKind }>("공간 종류", clientApi.patch(
    `/api/client/admin/workspaces/${encodeURIComponent(workspaceId)}/kind`,
    { kind, reason },
  ));
}

export async function searchEvents(query: string): Promise<AdminEventItem[]> {
  return apiList<AdminEventItem>(clientApi.get(
    `/api/client/admin/events?query=${encodeURIComponent(query)}`,
  ));
}

// ── 시스템 프레임 · 감사 로그 ──

export type SystemFrame = {
  frameId: number;
  title?: string | null;
  frameType: RemoteFrameType;
  updatedAt?: string | null;
};

export async function listSystemFrames(): Promise<SystemFrame[]> {
  return apiList<SystemFrame>(clientApi.get("/api/client/admin/frames"));
}

/** 시스템 프레임을 발행한다. 발행해야 행사에서 고를 수 있다. */
export async function publishSystemFrame(frameId: number): Promise<PublishedFrameVersion> {
  return apiData<PublishedFrameVersion>("발행본", clientApi.post(
    `/api/client/admin/frames/${frameId}/versions`,
  ));
}

export async function listSystemFrameVersions(frameId: number): Promise<FrameVersionState[]> {
  return apiList<FrameVersionState>(clientApi.get(`/api/client/admin/frames/${frameId}/versions`));
}

export async function revokeSystemFrameVersion(frameVersionId: number, reason: string) {
  await clientApi.post(`/api/client/admin/frame-versions/${frameVersionId}/revoke`, { reason });
}

export async function restoreSystemFrameVersion(frameVersionId: number) {
  await clientApi.post(`/api/client/admin/frame-versions/${frameVersionId}/restore`);
}

export type AdminUser = {
  userId: string;
  email?: string | null;
  username?: string | null;
  provider?: string | null;
  /** `ROLE_USER` · `ROLE_ADMIN`. */
  userRole?: string | null;
  userStatus: string;
  createdAt?: string | null;
};

/** 이메일이 정확히 같은 계정. 없으면 빈 목록이다. 소셜 계정 때문에 같은 이메일이 여러 행일 수 있다. */
export async function searchUsers(email: string): Promise<AdminUser[]> {
  return apiList<AdminUser>(clientApi.get(`/api/client/admin/users?${new URLSearchParams({ email }).toString()}`));
}

export async function blockUser(userId: string, reason: string): Promise<{ userId: string; userStatus: string }> {
  return apiData<{ userId: string; userStatus: string }>("계정 정지", clientApi.post(
    `/api/client/admin/users/${encodeURIComponent(userId)}/block`,
    { reason },
  ));
}

export async function unblockUser(userId: string, reason: string): Promise<{ userId: string; userStatus: string }> {
  return apiData<{ userId: string; userStatus: string }>("정지 해제", clientApi.post(
    `/api/client/admin/users/${encodeURIComponent(userId)}/unblock`,
    { reason },
  ));
}

export async function listAuditLogs(cursor: string | null): Promise<AuditLogPage> {
  const query = cursor ? `?${new URLSearchParams({ cursor }).toString()}` : "";
  const res = await clientApi.get<ApiEnvelope<AuditLogPage>>(`/api/client/admin/audit-logs${query}`);
  return res.data.data ?? { items: [] };
}
