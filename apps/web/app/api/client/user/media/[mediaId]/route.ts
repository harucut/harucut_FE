import { proxyRoute } from "@/app/api/client/_proxy";

/**
 * 사진 삭제.
 *
 * 404(GEN-031)는 "없는 사진이거나 남의 사진"을 구분하지 않는다 — 남의 것을 지우려 한
 * 사람에게 "그건 존재한다"는 정보를 주지 않으려는 것이다. 화면에서도 구분하지 않는다.
 */
export const DELETE = proxyRoute("DELETE", "/api/auth/user/media/[mediaId]");
