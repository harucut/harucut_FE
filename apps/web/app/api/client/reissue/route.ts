import { proxyRoute } from "@/app/api/client/_proxy";

// 쿠키(refreshToken) 기반 액세스 토큰 재발급. 백엔드가 새 토큰을 Set-Cookie로 내려주므로
// buildResponse가 그 쿠키를 브라우저로 되돌려준다(logout/reactivate와 동일 경로).
export const POST = proxyRoute("POST", "/api/harucut/reissue", { forwardBody: false });
