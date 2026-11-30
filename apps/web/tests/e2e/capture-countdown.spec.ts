import { expect, test } from "@playwright/test";

test.use({ launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] } });

/*
  3초 간격에서 셔터로 이어 찍으면 가운데 카운트다운 숫자가 둘 겹쳐 보였다(2026-11-30). 숫자와 찍힌 순간의 플래시가 같은
  부모 안에서 둘 다 숫자 key(countdown·shotCount)를 써서, 3번째 컷에서 둘 다 key 3 이 되면 React 가 지난 숫자를 남겼다.
  매 프레임 화면에 떠 있는 카운트다운 숫자가 늘 하나뿐인지 본다.
*/
test("셔터로 이어 찍어도 카운트다운 숫자는 하나만 보인다", async ({ page }) => {
  page.on("dialog", (dialog) => void dialog.dismiss());
  await page.goto("/");
  await page.getByRole("link", { name: "가입 없이 체험하기", exact: true }).first().click();
  await page.getByRole("button", { name: "이 프레임으로 찍기", exact: true }).click();
  await page.getByRole("button", { name: "카메라 켜기", exact: true }).click();
  await page.evaluate(() => {
    const w = window as unknown as { __maxCount: number };
    w.__maxCount = 0;
    const tick = () => {
      w.__maxCount = Math.max(w.__maxCount, document.querySelectorAll(".hc-count-tick").length);
      requestAnimationFrame(tick);
    };
    tick();
  });
  await page.getByRole("button", { name: "찍기 시작", exact: true }).click();
  const shutter = page.getByRole("button", { name: "바로 찍기", exact: true });
  // 숫자가 2 로 내려간 뒤 누르면 다시 3 이 된다 — 3번째 컷(shotCount 3)과 숫자 3 이 만나는 자리를 지난다.
  for (let shot = 1; shot <= 4; shot += 1) {
    await page.waitForTimeout(1_300);
    await shutter.click();
    await expect(page.getByLabel(`8컷 중 ${shot}컷 촬영됨`)).toBeVisible();
  }
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as unknown as { __maxCount: number }).__maxCount)).toBe(1);
});
