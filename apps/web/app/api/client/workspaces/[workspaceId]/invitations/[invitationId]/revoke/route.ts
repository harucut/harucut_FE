import { proxyRoute } from "@/app/api/client/_proxy";

export const POST = proxyRoute(
  "POST",
  "/api/auth/workspaces/[workspaceId]/invitations/[invitationId]/revoke",
);
