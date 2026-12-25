import type { SubscriptionSource } from "@harucut/shared";
import type { FreeCell } from "@/lib/frameCells";
/**
 * 모든 응답이 담기는 공통 봉투.
 *
 * `message` 와 `data` 는 **선택이다** — 스웨거가 못박아 뒀고 실측도 같다:
 * "message 는 실패일 때만 실린다. 성공 응답에는 키 자체가 없다",
 * "data 는 없으면 키 자체가 없다(데이터 없는 200 이 흔하다)".
 *
 * 예전에는 둘 다 필수로 적어 둬서, 값이 안 오는 응답에도 타입이 "있다"고 말했다.
 * 그래서 `res.data.data.foo` 가 컴파일은 통과하고 런타임에 터질 수 있었다.
 * 값이 반드시 필요한 자리에서는 `requireData()` 로 꺼낸다(lib/apiEnvelope.ts).
 */
export type ApiEnvelope<T> = {
  code: string;
  status: number;
  message?: string | null;
  data?: T;
};

type UserStatus =
  | "ACTIVE"
  | "DELETED"
  | "DELETED_REQUESTED"
  | "BLOCKED";

export type UserInfo = {
  // 서버가 주는 값은 숫자가 아니라 짧은 공개 식별자 문자열이다("Opwxk27uADEJ").
  // 실측 2026-08-20 — docs/backend-contract.md
  id: string;
  email: string;
  username: string;
  profileUrl: string | null;
  /** BLOCKED 면 마이페이지에서 로그아웃과 탈퇴만 할 수 있다. */
  userStatus?: UserStatus | null;
  // 서버 Provider enum 5종. 구글/애플 로그인도 실제로 내려온다.
  loginPlatform?: "GOOGLE" | "KAKAO" | "NAVER" | "APPLE" | "HARUCUT" | null;
  /**
   * 오늘 아는 등급일 뿐이다 — 서버는 새 등급이나 쿠폰 등급을 줄 수 있고, 그때 이 유니온은
   * 거짓말이 된다. 그래서 마이페이지는 모르는 값을 무료로 메우지 않는다
   * (app/mypage/page.tsx 의 planDisplayName). 그 분기는 타입상 도달 불가로 보여도
   * 죽은 코드가 아니다 — 걷어내지 않는다.
   *
   * 타입을 넓히지 않은 것은 의도다. `string` 으로 열면 app/theme/page.tsx 의
   * `useState<PlanTierCode | null>` 부터 줄줄이 번진다. 등급을 문자열로
   * 다루기로 정하면 그때 한 번에 옮긴다.
   */
  planTier?: PlanTierCode | null;
  monthlyPrice?: number | null;
};

export type LoginResponseData = {
  userStatus: UserStatus;
};

export type PresignedUploadContentType = "JPEG" | "PNG" | "WEBP" | "GIF";

export type UserMedia = {
  mediaId: number;
  s3Key: string;
  displayName?: string | null;
  /** 목록용 축소본(긴 변 512, JPEG). */
  thumbnailUrl?: string | null;
  /**
   * 화면에 그대로 띄우기 위한 URL.
   * `downloadUrl` 은 `Content-Disposition: attachment` 가 붙어 <img> 에 쓰기 나쁘다.
   */
  viewUrl?: string | null;
  downloadUrl?: string | null;
  createdAt?: string;
};

export type RemoteFrameType = "CLASSIC" | "WIDE" | "GRID" | "POLAROID";

export type RemoteFrameBackground =
  | {
      type: "COLOR";
      value: string;
    }
  | {
      type: "IMAGE";
      key?: string;
      /** 배경 이미지 자산 public id(ADR-0006 §2). 요청에 있으면 서버가 그 자산의 key 를 쓴다. */
      assetId?: string;
      opacity?: number;
      // 서버가 채워 주는 조회용 서명 URL(응답 전용). 요청에 실어도 무시된다.
      url?: string;
    };

export type RemoteFrameComponent = {
  id?: number | string;
  type: "PHOTO" | "STICKER" | "TEXT";
  source: string;
  key?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  scale?: number;
  rotation?: number;
  // 스웨거 ComponentResponse의 레이어 순서 필드는 zIndex 하나뿐이다(required).
  zIndex?: number;
  // 서버 응답은 `style` 로 온다 — `styleJson` 은 저장 요청의 이름이다(백엔드 확인). 읽는 쪽(lib/frameApi.ts)이 `styleJson ?? style` 로 둘 다 봐서 선언도 둘 다 둔다.
  style?: Record<string, unknown>;
  styleJson?: Record<string, unknown>;
  /** 편집기 잠금(ADR-0006 §3). 인가 근거가 아니다. */
  locked?: boolean;
  /** TEXT 의 구운 글자 층 key·조회 URL. 예전 서버는 내려주지 않았다(그땐 다시 저장할 때마다 다시 구웠다). */
  renderedKey?: string;
  renderedUrl?: string;
  /** PHOTO·STICKER 를 자산으로 저장했으면 그 public id. */
  assetId?: string | null;
  /** TEXT 의 구운 PNG 를 자산으로 저장했으면 그 public id. */
  renderedAssetId?: string | null;
};

// GET /api/auth/user/frame 응답.
// 서버는 **활성 프레임만** 내려준다 — 다운그레이드로 비활성된 초과분은 응답에 없다.
// 따라서 클라이언트가 보관 한도로 잠금 대상을 추정하면 안 된다(목록 = 사용 가능한 전부).
export type RemoteFrame = {
  frameId: number;
  /** 프레임이 속한 공간 public id. 시스템 프레임·공간이 없던 옛 프레임은 없다(백엔드 fork #18). */
  workspaceId?: string | null;
  title: string;
  description?: string;
  source?: string;
  frameType: RemoteFrameType;
  background?: RemoteFrameBackground;
  components: RemoteFrameComponent[];
  // 관리자가 등록한 기본 제공 프레임. 내 프레임 목록에 섞여 오지만 소유자가 아니라
  // 수정/삭제 요청은 403이 된다(FrameServiceImpl.validateOwner). 읽기 전용으로만 다뤄야 한다.
  isSystem?: boolean;
  // 칸별 누끼(boolean 4개, 촬영 슬롯 순서). 서버가 저장·반환한다.
  cellCutouts?: boolean[];
  /** 자유 사진 칸(P5) — 네 칸의 위치·크기·회전·모양·촬영 순번. 자유 칸 프레임일 때만 온다(lib/frameCells.ts). */
  cells?: FreeCell[] | null;
  // frameType으로 서버가 고정하는 캔버스 크기(요청값은 저장되지 않는다).
  canvasWidth?: number;
  canvasHeight?: number;
  /**
   * 낙관적 잠금 버전(ADR-0006 §3). 수정 저장(PUT)에 그대로 보낸다. 서버 값과 다르면 409 FRAME-002
   * 이고 `data.currentVersion` 에 서버의 현재 값이 실린다.
   */
  version?: number;
};

// GET /api/auth/user/subscription/usage 응답 (프레임 보관 한도·사용량).
// *Limit/*RemainingCount 가 -1 이거나 *Unlimited === true 이면 무제한을 의미한다.
// 결제 주기(시작/만료)는 이 엔드포인트에 없다. 필요해지면
// GET /api/auth/subscriptions 의 SubscriptionResponse.currentPeriodStart/currentPeriodEnd 를 쓴다.
export type SubscriptionUsage = {
  planTier: string;
  frameRetentionLimit: number;
  frameRetentionUsedCount: number;
  frameRetentionRemainingCount: number;
  frameRetentionUnlimited: boolean;
};

export type PlanTierCode = "BASIC" | "PLUS" | "PRO";

// GET /api/auth/subscriptions 응답.
export type Subscription = {
  /**
   * **실제로 적용 중인 등급.** 주기가 끝났는데 강등 배치가 아직 안 돌았으면
   * `status` 가 ACTIVE 여도 여기는 BASIC 으로 내려온다 — 권한 판정은 항상 이 값으로 한다.
   */
  planTier: PlanTierCode;
  /**
   * DB 원본이라 `planTier` 와 어긋나 보일 수 있다.
   * CANCELED 는 "자동갱신만 껐다"는 뜻이고 주기 끝까지는 유료 등급이 유지된다.
   */
  status: "ACTIVE" | "CANCELED" | "PAST_DUE" | "EXPIRED";
  /** BASIC 이면 키 자체가 없다. */
  currentPeriodStart?: string | null;
  /** BASIC 이면 키 자체가 없다. */
  currentPeriodEnd?: string | null;
  autoRenew?: boolean;
  /** 구독 출처(P4-B). 해지·변경은 이 출처에서만 된다. BASIC 이면 키가 없다. */
  source?: SubscriptionSource;
  /** 계정마다 고정인 UUID. 앱 구매 때 애플 appAccountToken·구글 obfuscatedAccountId 로 싣는다. */
  storeAccountToken?: string;
};

// ── 여러 API 파일이 같이 쓰는 값 ──
// studio·admin·event 파일이 같은 유니언을 각자 적어 두던 것을 여기 한 번만 둔다 — 서버가 값을 늘리면 여기만 고친다.
// 값이 같아도 뜻이 다른 것(초대 종류 vs 이용권 범위, 합성 상태 셋)은 일부러 모으지 않았다.

export type EventStatus = "DRAFT" | "LIVE" | "CAPTURE_CLOSED" | "ARCHIVED";

/** 촬영 경로 — 참가자 자기 기기(BYOD)·부스 기기(BOOTH). */
export type CaptureChannel = "BYOD" | "BOOTH";

/** 기한이 있는 서명 주소. */
export type SignedUrl = { url: string; expiresAt: string };

export type WorkspaceType = "PERSONAL" | "ORGANIZATION";
export type WorkspaceKind = "HOST" | "ENTERPRISE";

/** 이용권이 걸리는 범위. */
export type EntitlementScope = "WORKSPACE" | "EVENT";

export type PublishedFrameVersion = { frameVersionId: number; versionNo: number };

/** 프레임 발행본 하나의 상태. 회수된 것도 함께 온다. */
export type FrameVersionState = PublishedFrameVersion & {
  createdAt?: string | null;
  revokedAt?: string | null;
  revokedReason?: string | null;
};
