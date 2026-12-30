import { getApiErrorDetails } from "@/lib/apiError";

/**
 * 올린 사진의 완료 확인(complete). 서버 검증이 밀려 있으면(503 ASSET-006) 간격을 늘려 가며 다시 부른다.
 * 회원 업로드와 행사 촬영이 같이 쓴다. 기다릴 시간은 부르는 쪽이 정한다 — 행사장은 한꺼번에 몰려 더 오래 기다린다.
 */
export async function retryWhileVerifying<T>(complete: () => Promise<T>, delaysMs: readonly number[]): Promise<T> {
  for (const delay of delaysMs) {
    try {
      return await complete();
    } catch (error) {
      if (getApiErrorDetails(error).code !== "ASSET-006") throw error;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  return complete();
}
