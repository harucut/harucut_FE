import { expect, test } from "@playwright/test";
import { installCanvasCamera, shootUntilSelect } from "./fixtures/canvasCamera";

/*
  고르기 → 꾸미기 → 완성의 방문 기록(lib/decorateHistory.ts). 완성한 뒤 뒤로가기는 고르기·꾸미기를 다시 지나지 않고
  촬영 앞(프레임 고르기)으로 간다. 꾸미기의 「사진 다시 고르기」로 갔다가 브라우저 앞으로가기로 돌아와 완성해도 같다 —
  예전에는 그 경우 고르기 기록이 남아 첫 뒤로가기가 완성 화면으로 되튕겼다(2026-12-03 릴리스 #642 Codex 리뷰).
*/
test("「사진 다시 고르기」 → 앞으로가기 → 완성해도, 완성 뒤 뒤로가기는 고르기로 되튕기지 않는다", async ({ page }) => {
  page.on("dialog", (dialog) => dialog.accept());
  await installCanvasCamera(page);
  await page.goto("/");
  await page.getByRole("link", { name: "가입 없이 체험하기", exact: true }).first().click();
  await page.getByRole("button", { name: "이 프레임으로 찍기", exact: true }).click();
  await page.getByRole("button", { name: "카메라 켜기", exact: true }).click();
  await page.getByRole("button", { name: "찍기 시작", exact: true }).click();
  await shootUntilSelect(page);

  for (let index = 1; index <= 4; index++) {
    await page.getByRole("button", { name: `${index}번 사진 선택`, exact: true }).click();
  }
  await page.getByRole("button", { name: "꾸미러 가기", exact: true }).click();
  await page.waitForURL(/\/create\/decorate$/);

  await page.getByRole("link", { name: "사진 다시 고르기" }).click();
  await page.waitForURL(/\/create\/select$/);
  await page.goForward();
  await page.waitForURL(/\/create\/decorate$/);

  await page.getByRole("button", { name: "하루컷 생성하기", exact: true }).click();
  await page.waitForURL(/\/create\/result$/);

  await page.goBack();
  await expect(page.getByRole("button", { name: "이 프레임으로 찍기", exact: true })).toBeVisible();
  await expect(page).not.toHaveURL(/\/create\/(select|decorate|result)$/);
});
