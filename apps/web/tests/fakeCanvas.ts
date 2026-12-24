/**
 * **테스트 전용.** jsdom 에는 2D 컨텍스트도 `toBlob` 도 없다 — 그 자리에 끼우는 가짜 한 벌.
 *
 * 운영 코드에서 import 하지 않는다. 파일마다 가짜 캔버스를 한 벌씩 손으로 적던 것을 모았다.
 * 실제 픽셀 복사를 흉내 내야 하는 테스트(`frameFilters.test`, `imageDecode.test`)는 종류가 달라 여기 것을 쓰지 않는다.
 */

type CanvasCall = [name: string, ...args: unknown[]];

/**
 * 부른 것을 전부 받아 적는 가짜 2D 컨텍스트.
 *
 * - 메서드는 무엇이든 불러도 된다. `calls` 에 `[이름, ...인자]` 로 남는다.
 * - 속성 대입(`fillStyle = …`)은 `sets` 에 남고, 다시 읽으면 그 값이 나온다.
 * - `own` 에 준 함수는 받아 적은 뒤 대신 실행한다(돌려줄 값이 필요한 `getImageData` 등). 함수가 아닌 값은 속성의 초깃값이다.
 */
export function recordingContext(own: Record<string, unknown> = {}) {
  const calls: CanvasCall[] = [];
  const sets: Array<[name: string, value: unknown]> = [];
  const values: Record<string, unknown> = {};
  const methods: Record<string, (...args: unknown[]) => unknown> = {};

  for (const [name, value] of Object.entries(own)) {
    if (typeof value !== "function") values[name] = value;
  }

  const ctx = new Proxy(values, {
    get(_target, name) {
      if (typeof name !== "string") return undefined;
      if (name in values) return values[name];
      // 같은 이름은 같은 함수를 준다 — `ctx.drawImage.mock` 처럼 들고 있다가 다시 보는 쪽이 있다.
      methods[name] ??= (...args: unknown[]) => {
        calls.push([name, ...args]);
        const impl = own[name];
        return typeof impl === "function" ? impl(...args) : undefined;
      };
      return methods[name];
    },
    set(_target, name, value) {
      if (typeof name !== "string") return true;
      sets.push([name, value]);
      values[name] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;

  return {
    ctx,
    calls,
    sets,
    /** 그 이름으로 부른 호출들의 인자. */
    argsOf: (name: string) => calls.filter((call) => call[0] === name).map((call) => call.slice(1)),
  };
}

/**
 * 모든 `<canvas>` 가 `context` 를 돌려주고 `toBlob` 이 `blob` 을 주게 한다(null 이면 인코딩 실패).
 * `jest.spyOn` 이라 `jest.restoreAllMocks()` 로 되돌아간다. `context`·`blob` 을 함수로 주면 부를 때마다 묻는다.
 */
export function installFakeCanvas(
  context: CanvasRenderingContext2D | (() => CanvasRenderingContext2D),
  blob: Blob | null | (() => Blob | null) = () => new Blob(["fake"], { type: "image/png" }),
) {
  const getContext = jest
    .spyOn(HTMLCanvasElement.prototype, "getContext")
    .mockImplementation((() =>
      typeof context === "function" ? context() : context) as unknown as typeof HTMLCanvasElement.prototype.getContext);
  const toBlob = jest
    .spyOn(HTMLCanvasElement.prototype, "toBlob")
    .mockImplementation((callback: BlobCallback) => {
      callback(typeof blob === "function" ? blob() : blob);
    });
  return { getContext, toBlob };
}
