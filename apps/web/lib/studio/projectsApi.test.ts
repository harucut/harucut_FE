/** @jest-environment node */

/**
 * Studio 프로젝트·기본값 API 어댑터가 보내는 요청과 돌려주는 값(tests/requestCases.ts).
 */
import * as projects from "@/lib/studio/projectsApi";
import { describeRequestCases, type RequestCase } from "@/tests/requestCases";

const DEFAULTS = { resultRetentionDays: 90 };

const cases: RequestCase[] = [
  { name: "listProjects", call: () => projects.listProjects("Ws/1"), method: "GET", path: "/api/client/workspaces/Ws%2F1/projects", data: [{ projectId: "Pr1" }], empty: { value: [] } },
  {
    name: "createProject",
    call: () => projects.createProject("Ws/1", "가을 행사"),
    method: "POST",
    path: "/api/client/workspaces/Ws%2F1/projects",
    body: { name: "가을 행사" },
    empty: "throws",
  },
  {
    name: "updateProject",
    call: () => projects.updateProject("Pr/1", { name: "겨울 행사", archived: true, brandDefaults: DEFAULTS }),
    method: "PATCH",
    path: "/api/client/projects/Pr%2F1",
    body: { name: "겨울 행사", archived: true, brandDefaults: { resultRetentionDays: 90 } },
    empty: "throws",
  },
  {
    name: "getWorkspaceBrandDefaults",
    call: () => projects.getWorkspaceBrandDefaults("Ws/1"),
    method: "GET",
    path: "/api/client/workspaces/Ws%2F1/brand-defaults",
    data: { workspaceId: "Ws/1", brandDefaults: { resultRetentionDays: 90 } },
    returns: { resultRetentionDays: 90 },
    empty: "throws",
  },
  {
    name: "getWorkspaceBrandDefaults(아직 정한 값 없음 — 빈 객체)",
    call: () => projects.getWorkspaceBrandDefaults("Ws1"),
    method: "GET",
    path: "/api/client/workspaces/Ws1/brand-defaults",
    data: { workspaceId: "Ws1", brandDefaults: null },
    returns: {},
    empty: "throws",
  },
  {
    name: "updateWorkspaceBrandDefaults",
    call: () => projects.updateWorkspaceBrandDefaults("Ws/1", { resultRetentionDays: null }),
    method: "PATCH",
    path: "/api/client/workspaces/Ws%2F1/brand-defaults",
    // null 은 「이 칸을 지운다」다 — 키가 빠지지 않고 null 로 간다.
    body: { resultRetentionDays: null },
    data: { workspaceId: "Ws/1" },
    returns: {},
    empty: "throws",
  },
  {
    name: "getEffectiveSettings",
    call: () => projects.getEffectiveSettings("Ev/1"),
    method: "GET",
    path: "/api/client/events/Ev%2F1/effective-settings",
    data: { settings: { name: "결혼식" }, sources: { name: "EVENT" } },
    empty: "throws",
  },
  {
    name: "getEffectiveSettings(키가 빠진 응답 — 빈 객체로 채운다)",
    call: () => projects.getEffectiveSettings("Ev1"),
    method: "GET",
    path: "/api/client/events/Ev1/effective-settings",
    data: {},
    returns: { settings: {}, sources: {} },
    empty: "throws",
  },
  { name: "listProjectMembers", call: () => projects.listProjectMembers("Pr/1"), method: "GET", path: "/api/client/projects/Pr%2F1/members", data: [{ userId: "U1" }], empty: { value: [] } },
  {
    name: "putProjectMember",
    call: () => projects.putProjectMember("Pr/1", "U#1", ["MANAGE_EVENT"], ["VIEW_PHOTOS"]),
    method: "PUT",
    path: "/api/client/projects/Pr%2F1/members/U%231",
    body: { operations: ["MANAGE_EVENT"], permissions: ["VIEW_PHOTOS"] },
    data: { userId: "U#1" },
    // data 가 없어도 실패가 아니라 null 이다(둘 다 비워 보내 멤버를 빼는 경우).
    empty: { value: null },
  },
  {
    name: "removeProjectMember",
    call: () => projects.removeProjectMember("Pr/1", "U#1"),
    method: "DELETE",
    path: "/api/client/projects/Pr%2F1/members/U%231",
    returns: undefined,
    empty: { value: undefined },
  },
];

describeRequestCases("Studio 프로젝트 API 어댑터", cases, { credentials: "include" });
