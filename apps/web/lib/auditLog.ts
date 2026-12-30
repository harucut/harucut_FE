/** 서버 AuditLogPage.Item. 시스템·탈퇴 사용자가 한 일이면 actorName 키가 없다. */
export type AuditLogItem = {
  action: string;
  actorName?: string | null;
  eventId?: string | null;
  targetType?: string | null;
  targetId?: string | null;
  /** 행동별 세부(JSON 문자열). */
  detail?: string | null;
  createdAt: string;
};

export type AuditLogPage = { items: AuditLogItem[]; nextCursor?: string | null };
