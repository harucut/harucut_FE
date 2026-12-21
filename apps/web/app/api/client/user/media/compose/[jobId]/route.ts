import { proxyRoute } from "@/app/api/client/_proxy";

/** 합성 Job 상태 폴링. status 는 PENDING · DONE · FAILED 셋뿐이다(RUNNING 은 없다). */
export const GET = proxyRoute("GET", "/api/auth/user/media/compose/[jobId]");
