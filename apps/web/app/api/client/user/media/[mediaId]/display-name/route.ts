import { proxyRoute } from "@/app/api/client/_proxy";

export const PATCH = proxyRoute("PATCH", "/api/auth/user/media/[mediaId]/display-name");
