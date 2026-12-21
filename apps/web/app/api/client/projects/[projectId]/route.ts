import { proxyRoute } from "@/app/api/client/_proxy";

/** 프로젝트 수정 — `name`·`brandDefaults`(키마다 머지 패치)·`archived` 중 보낸 것만. */
export const PATCH = proxyRoute("PATCH", "/api/auth/projects/[projectId]");
