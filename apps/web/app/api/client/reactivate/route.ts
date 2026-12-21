import { proxyRoute } from "@/app/api/client/_proxy";

export const POST = proxyRoute("POST", "/api/harucut/reactivate", {
  forwardBody: false,
});
