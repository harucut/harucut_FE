import { proxyRoute } from "@/app/api/client/_proxy";

/** 운영자가 이 사진의 결과 링크를 전부 끊는다(오발송 등). 사진은 지우지 않는다. 사유는 감사 로그에 남는다. */
export const POST = proxyRoute(
  "POST",
  "/api/auth/events/[eventId]/photos/[photoId]/result-access/revoke",
);
