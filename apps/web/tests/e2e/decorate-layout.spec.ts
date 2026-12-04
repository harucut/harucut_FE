import { expect, test } from "@playwright/test";
import { installCanvasCamera, shootUntilSelect } from "./fixtures/canvasCamera";

/*
  꾸미기 미리보기는 제 칸 안에 들어간다. 예전에는 높이만 묶고 폭을 비율에 맡겨, 가로로 넓은 프레임(가로 4컷)이
  넓은 화면의 두 칸 배치에서 칸 밖으로 넘쳐 오른쪽 패널(테두리·보정·이름)을 덮었다(2026-12-04 가로 화면 제보).
*/
test("가로 4컷도 꾸미기 미리보기가 칸 안에 들어가고 옆 패널을 덮지 않는다", async ({ page }) => {
  test.slow();
  page.on("dialog", (dialog) => dialog.accept());
  await page.setViewportSize({ width: 1288, height: 692 });
  await installCanvasCamera(page);
  await page.goto("/");
  await page.getByRole("link", { name: "가입 없이 체험하기", exact: true }).first().click();
  await page.getByRole("button", { name: "가로 4컷" }).first().click();
  await page.getByRole("button", { name: "이 프레임으로 찍기", exact: true }).click();
  await page.getByRole("button", { name: "카메라 켜기", exact: true }).click();
  await page.getByRole("button", { name: "찍기 시작", exact: true }).click();
  await shootUntilSelect(page);
  for (let index = 1; index <= 4; index++) {
    await page.getByRole("button", { name: `${index}번 사진 선택`, exact: true }).click();
  }
  await page.getByRole("button", { name: "꾸미러 가기", exact: true }).click();
  await page.waitForURL(/\/create\/decorate$/);

  // 미리보기는 비율(aspect-ratio)로 그린 프레임 상자다. 칸은 그것을 담은 첫 section.
  const cardLocator = page.locator("main section").first();
  const preview = cardLocator.locator('[style*="aspect-ratio"]').first();
  await expect(preview).toBeVisible();
  const box = await preview.boundingBox();
  const card = await cardLocator.boundingBox();
  const create = await page.getByRole("button", { name: "하루컷 생성하기", exact: true }).boundingBox();
  if (!box || !card || !create) throw new Error("layout boxes missing");

  expect(box.x).toBeGreaterThanOrEqual(card.x);
  expect(box.x + box.width).toBeLessThanOrEqual(card.x + card.width + 0.5);
  expect(box.y + box.height).toBeLessThanOrEqual(card.y + card.height + 0.5);
  // 옆 패널과 겹치지 않는다.
  expect(box.x + box.width).toBeLessThanOrEqual(create.x);
});
