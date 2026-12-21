import { proxyRoute } from "@/app/api/client/_proxy";

export const GET = proxyRoute("GET", "/api/auth/user/media/[mediaId]/download-url");
