"use client";

import { useEffect } from "react";

/**
 * 진행 중인 작업(촬영본·업로드·꾸미기 편집)이 있을 때 브라우저 새로고침/닫기/이탈에
 * 확인 프롬프트를 띄운다. 비회원의 촬영 세션은 메모리에만 있어 이탈 한 번에 사라진다 —
 * 그것을 최소한 경고로 막는다. (회원의 촬영 세션은 이 기기에 남지만
 * (lib/shootSessionPersistence.ts) 완성 전에 나가면 다음 만들기는 새 촬영이라 경고는 그대로 둔다.)
 *
 * 주의: beforeunload는 새로고침·탭 닫기·사이트 이탈만 가로챈다. 앱 내부 SPA 이동
 * (router.push)은 대상이 아니다.
 */
export function useUnsavedWorkGuard(hasUnsavedWork: boolean) {
  useEffect(() => {
    if (!hasUnsavedWork) return;

    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // 일부 브라우저는 returnValue가 설정돼 있어야 기본 확인창을 띄운다(문구는 무시됨).
      event.returnValue = "";
      return "";
    };

    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [hasUnsavedWork]);
}
