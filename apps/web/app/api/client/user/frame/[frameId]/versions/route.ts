import { proxyRoute } from "@/app/api/client/_proxy";

export const GET = proxyRoute("GET", "/api/auth/user/frame/[frameId]/versions");

/** 지금 저장된 프레임을 고칠 수 없는 발행본으로 고정한다. 행사에는 발행본을 연결한다. */
export const POST = proxyRoute("POST", "/api/auth/user/frame/[frameId]/versions");
