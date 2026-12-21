import { proxyRoute } from "@/app/api/client/_proxy";

// 스웨거상 프로필 이미지 변경은 PATCH만 존재한다. (이전 POST 폴백 핸들러 제거)
export const PATCH = proxyRoute("PATCH", "/api/auth/user/change/profile-image");
