import { proxyRoute } from "@/app/api/client/_proxy";

/** 계약 결제 다시 확인(ADMIN) — PORTONE 근거를 PortOne 조회로 다시 대조한다. 웹훅이 근거 등록보다 먼저 온 계약용. */
export const POST = proxyRoute(
  "POST",
  "/api/admin/contracts/[contractId]/payment-verification",
);
