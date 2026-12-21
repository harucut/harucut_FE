/**
 * jsdom 은 레이아웃을 계산하지 않는다 — `offsetParent` 가 언제나 null 이라 `useModalDialog` 의
 * 「보이는 요소」 필터가 전부 걸러 버리고, 포커스 트랩이 돌지 않는다.
 *
 * 포커스·Tab 을 단언하는 시험 파일이 맨 위에서 한 번 부른다. 그 파일이 도는 동안만
 * `offsetParent` 를 부모 요소로 흉내 내고, 끝나면 되돌린다. 전역(jest.setup.ts)으로 올리지 않는 것은
 * 다른 화면 시험의 포커스 동작까지 한꺼번에 달라지기 때문이다.
 */
export function fakeVisibleLayout() {
  const originalOffsetParent = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetParent");

  beforeAll(() => {
    Object.defineProperty(HTMLElement.prototype, "offsetParent", {
      configurable: true,
      get(this: HTMLElement) {
        return this.parentElement;
      },
    });
  });

  afterAll(() => {
    if (originalOffsetParent) {
      Object.defineProperty(HTMLElement.prototype, "offsetParent", originalOffsetParent);
    }
  });
}
