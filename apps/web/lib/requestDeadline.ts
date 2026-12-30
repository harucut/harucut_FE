/**
 * 「안 끝나면 사용자가 갇히는」 요청 한 번에 거는 기본 상한. **실측이 아니다** — 같은 성격의 자리들
 * (재발급·회원 판정·삭제·합성 조회·행사 요청·저장 프레임 확인)이 각자 30초를 적고 주석으로만 서로를
 * 가리키던 것을 한 값으로 묶었다. 자리마다의 근거는 그 자리의 상수 주석에 있다.
 * `lib/themeEditorStore.ts` 의 `ASSET_QUEUE_WAIT_LIMIT_MS`(30초)도 같은 결의 값이다.
 */
export const DEFAULT_REQUEST_DEADLINE_MS = 30_000;

type DeadlineOptions = {
  /** 호출부의 취소. 안쪽 signal 로 이어 준다. */
  signal?: AbortSignal;
  /**
   * 상한으로 **우리가** 끊었을 때만 이 오류로 바꿔 던진다. 상한이 지났으면 무슨 오류가 왔든 접는다 —
   * 기다린 시간은 이미 넘겼고 결과를 모르는 것도 같다. 호출부의 취소와 겹치면 취소를 앞세운다(원래 오류 그대로).
   */
  onTimeout?: () => Error;
};

/** 사용자 조작을 잠그는 요청은 회선이 응답 없이 끊겨도 끝나야 한다. */
export async function withRequestDeadline<T>(
  milliseconds: number,
  operation: (signal: AbortSignal) => Promise<T>,
  { signal, onTimeout }: DeadlineOptions = {},
): Promise<T> {
  const controller = new AbortController();
  let deadlineHit = false;
  const timer = setTimeout(() => {
    deadlineHit = true;
    controller.abort();
  }, milliseconds);
  const relayAbort = () => controller.abort();
  // 이미 취소된 signal 은 abort 이벤트를 다시 내지 않는다.
  if (signal?.aborted) controller.abort();
  signal?.addEventListener("abort", relayAbort, { once: true });
  try {
    return await operation(controller.signal);
  } catch (error) {
    if (deadlineHit && onTimeout && !signal?.aborted) throw onTimeout();
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", relayAbort);
  }
}
