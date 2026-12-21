import { proxyRoute } from "@/app/api/client/_proxy";

/** 시스템 프레임의 발행본 목록(ADMIN). 회수된 것도 함께 온다. */
export const GET = proxyRoute("GET", "/api/admin/frames/[frameId]/versions");

/** 시스템 프레임 발행(ADMIN). 발행해야 행사에서 고를 수 있다. */
export const POST = proxyRoute("POST", "/api/admin/frames/[frameId]/versions");
