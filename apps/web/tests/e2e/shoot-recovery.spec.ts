import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { stubAuthenticatedApi } from "./fixtures/apiStub";
import { shootUntilSelect, storedDraftShotCount } from "./fixtures/canvasCamera";

test.use({ launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] } });

/*
  찍던 사진은 이어 찍지 않는다(2026-11-15 「도중에 나가면 새로 찍어야지」, 「찍던 사진 있음은 대체 왜 안 빠지는 거냐고
  삭제하라고」). 찍는 도중에 앱을 벗어나거나 문서가 다시 열리면 찍은 컷을 비우고 0/8 부터 다시 찍는다 — 「이어서 찍기」도
  「촬영하던 사진이 있어요」도 없다. 비회원은 처음부터 이 기기에 쓰지 않는다(lib/shootSessionPersistence.ts).
*/

test("회원이 찍던 컷은 앱을 벗어나거나 다시 열면 비우고 처음부터 찍는다", async ({ page, baseURL }) => {
  page.on("dialog", async (dialog) => {
    if (dialog.type() === "beforeunload") await dialog.accept();
    else await dialog.dismiss();
  });
  await stubAuthenticatedApi(page);
  await page.context().addCookies([{ name: "accessToken", value: "qa-member", url: baseURL! }]);
  await page.goto("/create");
  await page.getByRole("button", { name: "이 프레임으로 찍기", exact: true }).click();
  const camera = page.getByRole("button", { name: "카메라 켜기", exact: true });
  const start = page.getByRole("button", { name: "찍기 시작", exact: true });
  await expect(camera.or(start)).toBeVisible();
  if (await camera.isVisible()) await camera.click();
  await start.click();
  await page.getByRole("button", { name: "바로 찍기", exact: true }).click();
  await expect(page.getByLabel("8컷 중 1컷 촬영됨")).toBeVisible();
  await expect.poll(() => storedDraftShotCount(page)).toBeGreaterThan(0);

  // 앱 전환: 촬영을 멈추고 찍은 컷을 비운다.
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expect(page.getByLabel("8컷 중 0컷 촬영됨")).toBeVisible();
  await expect(camera).toBeVisible();
  await expect.poll(() => storedDraftShotCount(page)).toBe(0);

  // 문서가 다시 열려도 처음부터다 — 셔터는 「찍기 시작」, 「이어서 찍기」는 없다.
  await page.reload();
  await expect(page).toHaveURL(/\/create\/capture$/);
  await expect(page.getByLabel("8컷 중 0컷 촬영됨")).toBeVisible();
  await expect(camera.or(start)).toBeVisible();
  if (await camera.isVisible()) await camera.click();
  await expect(start).toBeVisible();
  await expect(page.getByRole("button", { name: "이어서 찍기" })).toHaveCount(0);

  // 만들기에 다시 들어와도 묻지 않고 새 촬영이다.
  await page.goto("/create");
  await expect(page.getByRole("button", { name: "이 프레임으로 찍기", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "촬영하던 사진이 있어요" })).toHaveCount(0);
});

test("비회원이 찍은 컷은 이 기기에 남지 않고, 통신이 끊겨도 끝까지 만들어 받는다", async ({ page }, testInfo) => {
  // 여덟 장 촬영 + 합성 + 다운로드를 한 시험에서 한다. 느린 CI 러너에서도 기본 60초에 묶이지 않게 한도를 세 배로 둔다.
  test.slow();
  page.on("dialog", async (dialog) => {
    if (dialog.type() === "beforeunload") await dialog.accept();
    else await dialog.dismiss();
  });
  const apiRequests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api/") || url.hostname === "api.harucut.com") apiRequests.push(request.url());
  });
  await page.goto("/");
  await page.getByRole("link", { name: "가입 없이 체험하기", exact: true }).first().click();
  await page.getByRole("button", { name: "이 프레임으로 찍기", exact: true }).click();
  await page.getByRole("button", { name: "카메라 켜기", exact: true }).click();
  await page.getByRole("button", { name: "찍기 시작", exact: true }).click();
  await page.getByRole("button", { name: "바로 찍기", exact: true }).click();
  await expect(page.getByLabel(/8컷 중 [1-8]컷 촬영됨/)).toBeVisible();
  // 한 컷 찍고 잠시 기다려도 이 기기에는 아무것도 쓰지 않는다.
  await page.waitForTimeout(1_000);
  expect(await storedDraftShotCount(page)).toBe(0);

  // 새 문서: 비회원에게는 「촬영하던 사진이 있어요」도 「새로 시작하기」도 없다 — 바로 프레임 고르기다.
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await page.goto("/create");
  await expect(page.getByRole("button", { name: "이 프레임으로 찍기", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "촬영하던 사진이 있어요" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "새로 시작하기" })).toHaveCount(0);

  // 여행 중 통신이 끊겨도 처음부터 찍어 끝까지 만든다.
  await page.getByRole("button", { name: "이 프레임으로 찍기", exact: true }).click();
  const camera = page.getByRole("button", { name: "카메라 켜기", exact: true });
  const start = page.getByRole("button", { name: "찍기 시작", exact: true });
  await expect(camera.or(start)).toBeVisible();
  if (await camera.isVisible()) await camera.click();
  await page.context().setOffline(true);
  await start.click();
  await shootUntilSelect(page);
  for (let index = 1; index <= 4; index++) {
    await page.getByRole("button", { name: `${index}번 사진 선택`, exact: true }).click();
  }
  await page.getByRole("button", { name: "꾸미러 가기", exact: true }).click();
  await page.getByRole("button", { name: "하루컷 생성하기", exact: true }).click();
  const downloadButton = page.getByRole("link", { name: "사진 저장", exact: true });
  await expect(downloadButton).toBeVisible({ timeout: 15_000 });
  const completed = page.waitForEvent("download");
  await downloadButton.click();
  const download = await completed;
  expect(download.suggestedFilename()).toMatch(/\.jpg$/);
  const bytes = await readFile((await download.path())!);
  expect([...bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
  expect(bytes.length).toBeGreaterThan(10_000);
  await page.context().setOffline(false);
  await page.screenshot({ path: testInfo.outputPath("guest-offline-result.png"), fullPage: true });
  expect(apiRequests).toEqual([]);
});
