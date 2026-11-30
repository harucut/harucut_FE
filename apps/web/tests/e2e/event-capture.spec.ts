import { expect, test, type Page } from "@playwright/test";

test.use({ launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] }, viewport: { width: 390, height: 844 } });

const event = {
  eventId: "evt-1", name: "민지·현우 결혼식", status: "LIVE", captureOpen: true, byodEnabled: true, boothEnabled: false,
  experienceVersion: 3, allowedLayouts: ["CLASSIC"],
  frames: [{ frameVersionId: 31, layoutType: "CLASSIC", sortOrder: 1, isDefault: true }],
  consentItems: [],
};

async function stub(page: Page) {
  const uploads: number[] = [];
  let n = 0;
  await page.route("**/api/client/**", async (route) => {
    const url = new URL(route.request().url());
    const p = url.pathname;
    const ok = (data: unknown) => route.fulfill({ json: { data } });
    if (p.endsWith("/public/events/test-wed")) return ok(event);
    if (p.endsWith("/participant/session")) return ok({ status: "ACTIVE" });
    if (p.endsWith("/results")) return ok([]);
    if (p.endsWith("/capture-runs")) return ok({ captureRunId: "run-1", experienceVersion: 3, stateVersion: 1, expiresAt: "2999-01-01T00:00:00Z" });
    if (p.endsWith("/upload-intents")) {
      uploads.push(JSON.parse(route.request().postData() ?? "{}").slotIndex);
      n += 1;
      return ok({ assetId: `a${n}`, uploadUrl: "https://upload.invalid/put", method: "PUT", headers: {}, expiresAt: "x" });
    }
    if (p.includes("/assets/") && p.endsWith("/complete")) return ok({});
    if (p.endsWith("/compose-jobs")) return ok({ jobId: 9, status: "PENDING", resultToken: "R".repeat(43), resultExpiresAt: "x" });
    return route.fulfill({ status: 404, json: { code: "GEN-031" } });
  });
  await page.route("https://upload.invalid/**", (route) => route.fulfill({ status: 200, body: "" }));
  return uploads;
}

/*
  행사 촬영은 개인 촬영과 같은 화면·같은 흐름이다(2026-11-30 「둘을 완벽하게 동일한걸로 해」) — 8장을 찍고(간격은 고른다)
  4장을 골라 보낸다. 멈추기·칸 다시 찍기는 없다. 행사 API 는 가로채서 답한다.
*/
test("행사 촬영은 개인 촬영과 같은 화면으로 8장을 찍고 4장을 골라 보낸다", async ({ page }) => {
  page.on("dialog", (d) => void d.dismiss());
  const uploads = await stub(page);
  await page.addInitScript(() => {
    localStorage.setItem("harucut:event:participant:evt-1", JSON.stringify({ token: "p-token", participantId: "p-1", expiresAt: "2999-01-01T00:00:00Z" }));
  });
  await page.goto("/e/test-wed");
  await page.getByRole("button", { name: "사진 찍기" }).click();
  const camera = page.getByRole("button", { name: "카메라 켜기", exact: true });
  const start = page.getByRole("button", { name: "찍기 시작", exact: true });
  await expect(camera.or(start)).toBeVisible();
  await expect(page.getByRole("button", { name: "8초 간격" })).toBeVisible();
  if (await camera.isVisible()) await camera.click();
  await start.click();
  const shutter = page.getByRole("button", { name: "바로 찍기", exact: true });
  for (let i = 1; i <= 8; i += 1) {
    await shutter.click();
    if (i < 8) await expect(page.getByRole("img", { name: `8컷 중 ${i}컷 촬영됨` })).toBeVisible();
  }
  await expect(page.getByRole("heading", { name: "사진 선택" })).toBeVisible();
  for (const pick of [1, 3, 5, 7]) await page.getByRole("button", { name: `${pick}번 사진 선택` }).click();
  // 프레임 미리보기는 프레임 비율 그대로다 — 좁은 화면에서 옆으로 늘어나 칸이 눌려 보이지 않는다(Codex 리뷰 #623).
  const ratios = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("[style*='aspect-ratio']")]
      .filter((el) => /\d+ \/ \d+/.test(el.style.aspectRatio) && el.getBoundingClientRect().width > 0)
      .map((el) => {
        const [w, h] = el.style.aspectRatio.split("/").map(Number);
        const rect = el.getBoundingClientRect();
        return { declared: w / h, actual: rect.width / rect.height };
      }),
  );
  expect(ratios.length).toBeGreaterThan(0);
  for (const { declared, actual } of ratios) expect(Math.abs(actual - declared)).toBeLessThan(0.02);
  await page.getByRole("button", { name: "이 사진으로 만들기" }).click();
  await expect.poll(() => uploads).toEqual([0, 1, 2, 3]);
});
