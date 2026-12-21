import { withRequestDeadline } from "./requestDeadline";

afterEach(() => jest.useRealTimers());
test("응답 없는 요청도 기한에 취소되어 호출부가 잠금 상태를 풀 수 있다", async () => {
  jest.useFakeTimers();
  const request = withRequestDeadline(60_000, (signal) => new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
  }));
  const result = expect(request).rejects.toMatchObject({ name: "AbortError" });
  await jest.advanceTimersByTimeAsync(60_000);
  await result;
  expect(jest.getTimerCount()).toBe(0);
});
test("요청이 끝나면 예약한 취소도 정리한다", async () => {
  jest.useFakeTimers();
  expect(await withRequestDeadline(30_000, async () => "saved")).toBe("saved");
  expect(jest.getTimerCount()).toBe(0);
});

const hangUntilAborted = (signal: AbortSignal) => new Promise<never>((_resolve, reject) => {
  signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
});

test("상한으로 끊긴 것만 onTimeout 의 오류로 바꾼다", async () => {
  jest.useFakeTimers();
  const request = withRequestDeadline(1_000, hangUntilAborted, { onTimeout: () => new Error("상한") });
  const result = expect(request).rejects.toThrow("상한");
  await jest.advanceTimersByTimeAsync(1_000);
  await result;

  // 상한 전에 난 오류는 그대로 올린다.
  await expect(
    withRequestDeadline(1_000, async () => { throw new Error("서버 오류"); }, { onTimeout: () => new Error("상한") }),
  ).rejects.toThrow("서버 오류");
  expect(jest.getTimerCount()).toBe(0);
});
test("호출부의 취소는 안쪽 signal 로 이어지고 AbortError 그대로 올라온다", async () => {
  jest.useFakeTimers();
  const caller = new AbortController();
  const request = withRequestDeadline(1_000, hangUntilAborted, { signal: caller.signal, onTimeout: () => new Error("상한") });
  const result = expect(request).rejects.toMatchObject({ name: "AbortError" });
  caller.abort();
  await result;
  expect(jest.getTimerCount()).toBe(0);
});
