/**
 * @jest-environment jsdom
 * @jest-environment-options {"url": "https://www.harucut.com/create"}
 */
import { useGuestTrialStore } from "@/lib/guestTrialStore";

// 운영(HTTPS)에서는 Secure 를 붙여 평문 구간으로 쿠키가 나가지 않게 한다. 주소가 https 여야 볼 수 있어 파일을 따로 둔다.
let written: string[];

beforeEach(() => {
  written = [];
  const real = Object.getOwnPropertyDescriptor(Document.prototype, "cookie")!;
  jest.spyOn(document, "cookie", "set").mockImplementation((value: string) => {
    written.push(value);
    real.set!.call(document, value);
  });
});

afterEach(() => jest.restoreAllMocks());

it("https 에서는 심을 때도 지울 때도 Secure 를 붙인다", () => {
  expect(location.protocol).toBe("https:");

  useGuestTrialStore.getState().enterGuestMode();
  expect(document.cookie).toContain("harucut_guest_trial=1");
  useGuestTrialStore.getState().exitGuestMode();
  expect(document.cookie).not.toContain("harucut_guest_trial");

  expect(written).toEqual([
    "harucut_guest_trial=1; path=/; max-age=604800; SameSite=Lax; Secure",
    "harucut_guest_trial=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax; Secure",
  ]);
});
