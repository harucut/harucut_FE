import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { GUEST_TRIAL_COOKIE } from "@/lib/guestTrialShared";
import { stubAuthenticatedApi } from "./fixtures/apiStub";

/** 쿠키를 심을 주소. playwright.config.ts 의 `use.baseURL` 한 곳에서 온다 — 여기서 포트를 다시 계산하지 않는다. */
function baseURL() {
  return test.info().project.use.baseURL!;
}

async function enableAuthenticatedContext(page: Page) {
  // 쿠키만으로는 부족하다. 인증 게이트가 클라이언트에 있어서 백엔드가 401을 주면 화면이
  // /login으로 갈아타고, 이 스펙이 검증하려는 "세션 상태가 없을 때의 복구"에 도달조차 못 한다.
  // 백엔드가 떠 있는 개발 머신에서만 실패하던 원인이라, API를 고정 응답으로 막아 둔다.
  await stubAuthenticatedApi(page);
  await page.context().addCookies([
    {
      name: "accessToken",
      value: "e2e-session",
      url: baseURL(),
    },
  ]);
}

async function enableGuestContext(page: Page) {
  await page.context().addCookies([
    {
      name: GUEST_TRIAL_COOKIE,
      value: "1",
      url: baseURL(),
    },
  ]);
}

const protectedRoutes = [
  "/home",
  "/create",
  "/create/capture",
  "/theme",
  "/theme/sticker",
  "/history",
  "/mypage",
];

for (const route of protectedRoutes) {
  test(`redirects ${route} to login when unauthenticated`, async ({ page }) => {
    await page.goto(route);

    await expect.poll(() => new URL(page.url()).pathname).toBe("/login");
    await expect
      .poll(() => new URL(page.url()).searchParams.get("redirectTo"))
      .toBe(route);
  });
}

test("preserves the original query string in redirectTo", async ({ page }) => {
  await page.goto("/create/capture?mode=retry");

  await expect.poll(() => new URL(page.url()).pathname).toBe("/login");
  await expect
    .poll(() => new URL(page.url()).searchParams.get("redirectTo"))
    .toBe("/create/capture?mode=retry");
});

/**
 * 촬영 화면에서 뒤로가기로 돌아와도 고른 컷 구성이 살아 있어야 한다.
 *
 * 촬영 화면에는 뒤로가기 단추가 없다(2026-11-15) — 기기·브라우저의 뒤로가기다. 돌아오는 주소에 프레임
 * 쿼리가 없으면 세션이 초기화되면서 컷 구성이 사라진다. 그래서 /create 이 떠나기 전에 주소에 적어 둔다.
 */
test("keeps the chosen frame when going back to frame selection", async ({ page }) => {
  // 랜딩의 「가입 없이 체험하기」와 같은 진입이다 — 체험 쿠키를 받고 /create 으로 간다.
  await page.goto("/create/start");
  await expect.poll(() => new URL(page.url()).pathname).toBe("/create");

  await page.getByRole("button", { name: "이 프레임으로 찍기" }).click();
  await page.waitForURL("**/create/capture");

  await expect(page.getByRole("link", { name: "프레임 다시 선택" })).toHaveCount(0);
  await page.goBack();
  // `**/create**` 로 기다리면 아직 /create/capture 인 상태에서 바로 통과한다.
  await page.waitForURL((url) => new URL(url).pathname === "/create");
  await expect(page.getByRole("heading", { name: "프레임 선택" })).toBeVisible();
  expect(new URL(page.url()).searchParams.get("frame")).not.toBeNull();
});

// 게스트 체험은 촬영까지다. 찍고 그 이미지를 받는 데까지만 열려 있다.
const guestAllowedRoutes = ["/create"];

for (const route of guestAllowedRoutes) {
  test(`keeps guests on ${route} instead of the login page`, async ({
    page,
  }) => {
    await enableGuestContext(page);
    await page.goto(route);

    expect(new URL(page.url()).pathname).not.toBe("/login");
  });
}

// 게스트에게 열린 곳은 /create 뿐이다(lib/protectedPaths.ts GUEST_ALLOWED_PREFIXES).
// 화면 문구가 "기록 보관·프레임 만들기는 가입 후"라고 말하는 것과 실제 권한이 맞아야 한다.
// 갤러리 불러오기는 따로 경로가 없다 — 사진 고르기 화면 안의 칸이다(2026-11-15). 촬영 밖 보호 경로만 막는다.
// (같은 파일 GUEST_MEMBER_ONLY_PREFIXES). 갤러리 불러오기는 가입 후다.
const guestBlockedRoutes = ["/history", "/theme"];

for (const route of guestBlockedRoutes) {
  test(`redirects guests away from ${route}`, async ({ page }) => {
    await enableGuestContext(page);
    const response = await page.goto(route);

    /*
      프록시가 보낸 곳은 마지막 응답의 주소로 본다. `guestNotice` 는 화면이 뜨면 GuestTrialBridge 가 읽고
      주소에서 걷어내므로, `page.url()` 을 기다리며 보면 이미 지워진 뒤일 수 있다(경로를 먼저 기다리는 사이에
      지워져 6번에 1번꼴로 실패했다). 응답의 주소는 바뀌지 않는다.
    */
    const redirected = new URL(response!.url());
    expect(redirected.pathname).toBe("/create");
    expect(redirected.searchParams.get("guestNotice")).toBe("restricted");

    // 쿼리가 실제로 읽혔다 — 안내가 뜨고, 주소는 /create 에 남고, 쓰고 난 쿼리는 걷힌다.
    await expect(page.getByText("지금은 체험 기능만 이용할 수 있어요")).toBeVisible();
    await expect.poll(() => new URL(page.url()).pathname).toBe("/create");
    await expect.poll(() => new URL(page.url()).searchParams.get("guestNotice")).toBeNull();
  });
}

const lateStepRoutes = [
  { route: "/create/select", expected: "/create" },
  { route: "/create/decorate", expected: "/create" },
  { route: "/create/result", expected: "/create" },
  { route: "/theme/sticker", expected: "/theme" },
] as const;

for (const { route, expected } of lateStepRoutes) {
  test(`authenticated direct visit to ${route} recovers to ${expected} when session state is missing`, async ({
    page,
  }) => {
    await enableAuthenticatedContext(page);
    await page.goto(route);

    await expect
      .poll(() => new URL(page.url()).pathname, { timeout: 15_000 })
      .toBe(expected);
  });
}

/**
 * 홈의 「최근 기록」 카드는 `/history#media-<id>` 로 들어온다.
 *
 * SPA 이동이라 첫 렌더에는 목록이 아직 없어서, 브라우저의 해시 스크롤이 한 번 헛돌고 끝난다.
 * 그대로 두면 어느 카드를 눌러도 목록 맨 위로만 간다.
 */
test("scrolls to the linked record after the history list loads", async ({
  page,
}) => {
  await stubAuthenticatedApi(page);
  await page.context().addCookies([
    { name: "accessToken", value: "guard-session", url: "http://localhost:3000" },
  ]);

  // 목록 맨 아래쪽 기록을 노린다 — 첫 화면에 보이는 것이면 "옮겼다"를 증명하지 못한다.
  await page.goto("/history#media-9109");

  const target = page.locator("#media-9109");
  await expect(target).toBeVisible();

  // 화면 안(뷰포트)에 들어와 있어야 한다.
  const inView = await target.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return box.top >= 0 && box.bottom <= window.innerHeight;
  });
  expect(inView).toBe(true);
});

// 정지 계정은 마이페이지에서 로그아웃과 탈퇴만 한다. 판정은 access 토큰의 status 클레임이고, 집행은 백엔드다.
test.describe("정지 계정", () => {
  function accessToken(status: string) {
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
    return `${encode({ alg: "none" })}.${encode({ exp: Math.floor(Date.now() / 1000) + 3600, status })}.e2e`;
  }

  async function signIn(page: Page, status: string) {
    await stubAuthenticatedApi(page);
    await page.context().addCookies([{ name: "accessToken", value: accessToken(status), url: baseURL() }]);
    if (status !== "BLOCKED") return;
    // 내 정보도 정지로 답한다. 정상으로 답하면 마이페이지가 「그새 풀렸다」로 보고 주소의 표시를 지워, 확인과 경주한다.
    await page.route("**/api/client/user-info", (route) =>
      route.fulfill({
        json: { code: "GEN-000", status: 200, data: { id: "UsE2E", email: "blocked@example.com", username: "정지 계정", profileUrl: null, userStatus: "BLOCKED" } },
      }),
    );
  }

  for (const route of ["/home", "/create", "/history", "/theme", "/studio", "/admin"]) {
    test(`${route} 는 마이페이지로 돌아간다`, async ({ page }) => {
      await signIn(page, "BLOCKED");
      await page.goto(route);
      await expect(page).toHaveURL(/\/mypage\?restricted=1$/);
    });
  }

  test("마이페이지는 제한 안내와 로그아웃·탈퇴만 보여 준다", async ({ page }) => {
    await signIn(page, "BLOCKED");
    await page.goto("/mypage");
    await expect(page.getByRole("heading", { name: "이용이 제한된 계정이에요" })).toBeVisible();
    await expect(page.getByRole("button", { name: "로그아웃", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "회원 탈퇴" })).toBeVisible();
    await expect(page.getByRole("link", { name: "행사 운영" })).toHaveCount(0);
  });

  test("활성 계정은 돌려보내지 않는다", async ({ page }) => {
    await signIn(page, "ACTIVE");
    await page.goto("/history");
    await expect(page).toHaveURL(/\/history$/);
  });
});
