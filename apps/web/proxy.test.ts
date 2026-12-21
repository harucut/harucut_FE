/** @jest-environment node */

// 프록시는 브라우저가 아니라 Next 런타임이 부르므로 node 환경에서 돌린다.

import { NextRequest } from "next/server";
import {
  GUEST_TRIAL_COOKIE,
  GUEST_TRIAL_COOKIE_MAX_AGE,
} from "@/lib/guestTrialShared";
import { PROTECTED_PATHS } from "@/lib/protectedPaths";
import { config, proxy } from "@/proxy";

const ORIGIN = "https://harucut.test";

function request(path: string, cookie?: string) {
  return new NextRequest(new URL(path, ORIGIN), {
    headers: cookie ? { cookie } : {},
  });
}

function guestRequest(path: string) {
  return request(path, `${GUEST_TRIAL_COOKIE}=1`);
}

const GUEST_RESTRICTED = `${ORIGIN}/create?guestNotice=restricted`;

/** 로그인했던 흔적만 남은 쿠키. JWT 모양이 아니라 프록시가 살아 있다고 볼 수 없다. */
const STALE_AUTH = "accessToken=stale-session";

/*
  **JWT 모양이기는 한데 페이로드가 깨진** 토큰 둘. 위 STALE_AUTH 는 점이 없어서 프록시가
  JWT 파싱에 들어가기도 전에 돌아 나오므로, 파싱 실패 처리(hasLiveAccessToken 의 catch)에는
  이 둘만 닿는다. 이 케이스가 없으면 그 catch 가 `true` 를 돌려주도록 뒤집어도 아래 테스트가
  전부 통과했다 — 그러면 쓰레기 쿠키 하나가 "살아 있는 회원"으로 읽힌다.
*/
/** base64 로 읽히지 않는 페이로드 — atob 이 던진다. */
const BROKEN_BASE64_AUTH = "accessToken=header.not*base64.signature";
/** base64 로는 읽히는데 JSON 이 아닌 페이로드 — JSON.parse 가 던진다. */
const BROKEN_JSON_AUTH = `accessToken=header.${Buffer.from("not-json").toString("base64url")}.signature`;

/** JWT 모양의 토큰. 프록시는 서명을 보지 않으므로 머리·꼬리는 자리만 채운다. */
function jwt(secondsFromNow: number, claims: Record<string, unknown> = {}) {
  const payload = Buffer.from(
    JSON.stringify({ exp: Math.floor(Date.now() / 1000) + secondsFromNow, ...claims }),
  ).toString("base64url");

  return `header.${payload}.signature`;
}

/** exp 만 든 access 토큰 쿠키. */
function accessToken(secondsFromNow: number) {
  return `accessToken=${jwt(secondsFromNow)}`;
}

describe("proxy 비회원 체험 분기", () => {
  test("촬영 흐름은 그대로 지나간다", async () => {
    const steps = [
      "/create",
      "/create/capture",
      "/create/select",
      "/create/result",
    ];

    for (const path of steps) {
      const response = await proxy(guestRequest(path));

      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
    }
  });

  /*
    사진 고르기 화면도 비회원에게 열려 있다. 갤러리에서 불러오기는 그 화면 안의 칸이고 회원에게만
    보인다 — 막는 것은 화면이다(app/create/select/page.tsx).
  */
  test.each(["/create/capture", "/create/select"])(
    "%s 는 세그먼트 프리페치 주소로 불러도 지나간다",
    async (path) => {
      const response = await proxy(guestRequest(`${path}.segments/_tree.segment`));

      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
    },
  );

  test("촬영 밖 보호 경로는 막는다", async () => {
    for (const path of ["/home", "/history", "/theme", "/mypage"]) {
      const response = await proxy(guestRequest(path));

      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toBe(GUEST_RESTRICTED);
    }
  });
});

describe("proxy 비인증 분기", () => {
  test("쿠키가 없으면 로그인으로 보낸다", async () => {
    const response = await proxy(request("/create/select"));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      `${ORIGIN}/login?redirectTo=%2Fcreate%2Fselect`,
    );
  });

  // 체험은 공개 진입점(`/create/start`)에서만 시작한다 — 보호 경로에서는 쿠키를 심지 않는다.
  test("쿼리가 붙은 보호 경로는 쿼리째 redirectTo 에 싣고, 체험 쿠키를 심지 않는다", async () => {
    const path = "/create?frame=classic&event=hongdae-2026";
    const response = await proxy(request(path));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      `${ORIGIN}/login?redirectTo=${encodeURIComponent(path)}`,
    );
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  test("공개 경로는 건드리지 않는다", async () => {
    const response = await proxy(request("/login"));

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });
});

/*
  게스트 → 회원 전환은 **로그인이 끝나는 자리에서만** 한다.

  보호 경로에서 프록시가 보는 것은 쿠키가 있는지뿐이라 죽은 토큰과 살아 있는 세션을
  구별하지 못한다. 예전에는 그것만 보고 체험 쿠키를 지웠는데, 그러면 죽은 쿠키가 남은
  사람이 "가입 없이 찍어보기"로 방금 심은 쿠키를 다음 요청에서 도로 잃었다.
  콜백에서 걷을 때는 access 토큰의 exp 까지 읽어 살아 있을 때만 걷는다.
*/
describe("proxy 회원 전환", () => {
  test("인증 쿠키가 남아 있어도 비회원 체험 쿠키를 지우지 않는다", async () => {
    for (const path of ["/create", "/create/capture"]) {
      const response = await proxy(
        request(path, `${STALE_AUTH}; ${GUEST_TRIAL_COOKIE}=1`),
      );

      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("set-cookie")).toBeNull();
    }
  });

  test("소셜 로그인 콜백에서는 체험 쿠키를 걷는다", async () => {
    const response = await proxy(
      request(
        "/oauth2/callback",
        `${accessToken(3600)}; ${GUEST_TRIAL_COOKIE}=1`,
      ),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    // 만료 시각을 과거로 준 Set-Cookie 가 나가야 브라우저 쿠키통에서 사라진다.
    expect(response.cookies.get(GUEST_TRIAL_COOKIE)?.value).toBe("");
  });

  /*
    회귀. 체험 전에 받아 둔 토큰이 남은 사람이 인가에 실패해 돌아오거나 브라우저 기록으로
    콜백을 다시 열면, 쿠키가 있다는 이유만으로 체험을 잃었다. 그 방문자는 이어지는 상태
    조회에서 401 을 받아 로그인 화면으로 밀려나므로 로그인도 체험도 없이 남는다.
  */
  test.each([
    ["만료된 access 토큰", accessToken(-3600)],
    ["형식이 다른 토큰", STALE_AUTH],
    ["페이로드가 base64 가 아닌 토큰", BROKEN_BASE64_AUTH],
    ["페이로드가 JSON 이 아닌 토큰", BROKEN_JSON_AUTH],
    // refresh 는 다른 기기 로그인으로 서버가 지울 수 있어 만료 전에도 죽어 있을 수 있다.
    ["refresh 토큰만", "refreshToken=stale-session"],
  ])("콜백에 %s 만 들고 왔으면 체험을 그대로 둔다", async (_label, cookie) => {
    const response = await proxy(
      request("/oauth2/callback", `${cookie}; ${GUEST_TRIAL_COOKIE}=1`),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  test("콜백에 빈손으로 돌아왔으면 체험을 그대로 둔다", async () => {
    // 인가에 실패해 인증 쿠키 없이 돌아온 사람. 체험까지 뺏지 않는다.
    const response = await proxy(guestRequest("/oauth2/callback"));

    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  test("콜백 경로가 matcher 에 들어 있다", () => {
    // 여기 빠지면 프록시가 콜백에서 아예 돌지 않아 위 두 케이스가 실제로는 일어나지 않는다.
    expect(config.matcher).toContain("/oauth2/callback");
  });
});

/*
  심는 체험 쿠키의 **속성**까지 고정한다. 지금 심는 자리는 공개 진입점(`/create/start`) 하나다.
  클라이언트(guestTrialStore.setGuestCookie)가 심는 것과 같아야 한쪽이 심고 다른 쪽이 못
  읽는 일이 없다. 값만 보면 max-age 를 60초로 줄여도, path 를 `/create` 으로 좁혀도 통과한다.
*/
describe("proxy 체험 쿠키 속성", () => {
  test("심는 체험 쿠키의 속성은 클라이언트와 같은 값이다", async () => {
    const cookie = (await proxy(request("/create/start"))).cookies.get(GUEST_TRIAL_COOKIE);

    expect(cookie?.value).toBe("1");
    // 기간은 공유 상수와 대조한다 — 숫자를 여기 또 적으면 그게 세 번째 사본이 된다.
    expect(cookie?.maxAge).toBe(GUEST_TRIAL_COOKIE_MAX_AGE);
    expect(cookie?.path).toBe("/");
    expect(cookie?.sameSite).toBe("lax");
    expect(cookie?.secure).toBe(true);
  });

  test("http 로 들어오면 Secure 를 붙이지 않는다", async () => {
    // 로컬 개발(http://localhost:3000)에서 Secure 를 붙이면 브라우저가 아예 저장하지 않아
    // 체험이 시작되지 않는다.
    const response = await proxy(
      new NextRequest(new URL("/create/start", "http://localhost:3000")),
    );

    expect(response.cookies.get(GUEST_TRIAL_COOKIE)?.value).toBe("1");
    expect(response.cookies.get(GUEST_TRIAL_COOKIE)?.secure).toBe(false);
  });
});

/*
  「게스트 쿠키 + 죽은 인증 쿠키」 조합. 프록시는 쿠키가 있는지만 보고 유효성은 화면이 인증 API 로 처리한다.
  예전에는 이 조합이 회원 전용 촬영 경로(갤러리 불러오기 화면)를 지나가 그 경로만 앞에서 막았다 — 2026-11-15 그
  화면을 사진 고르기 안으로 합치며 그 차단도 걷었다. 남은 규칙이 그대로인지 본다.
*/
describe("proxy 게스트 쿠키와 죽은 인증 쿠키가 함께 있을 때", () => {
  const DEAD_SESSIONS: [string, string][] = [
    ["회수된 refresh 쿠키", "refreshToken=revoked-elsewhere"],
    ["형식이 깨진 access 쿠키", STALE_AUTH],
    [
      "만료된 access 와 refresh",
      `${accessToken(-3600)}; refreshToken=revoked-elsewhere`,
    ],
  ];

  function guestWith(path: string, cookie: string) {
    return request(path, `${cookie}; ${GUEST_TRIAL_COOKIE}=1`);
  }

  /*
    반대쪽 못 — **촬영 밖 보호 경로까지 막지는 않는다.**

    한때 게스트 판정 전체를 인증 쿠키 통과 앞으로 옮겨 여기서도 307 을 줬는데, 그러면
    access 만 자연 만료된 **진짜 회원**이 체험 쿠키를 받은 순간
    `/home`·`/mypage`·`/history` 까지 통째로 막힌다. 미들웨어는 refresh 가 살아 있는지
    죽었는지 구별하지 못하므로(같은 쿠키 모양이다) 여기서 막는 것은 멀쩡한 회원을
    쫓아내는 쪽으로도 똑같이 작동한다.

    이 파일이 원래 세워 둔 규칙 ―「쿠키가 있으면 통과시키고 유효성은 화면이 인증 API 응답으로 처리한다」― 을
    그대로 둔다.
  */
  test.each(DEAD_SESSIONS)(
    "%s 가 있어도 촬영 밖 보호 경로는 인증 쿠키를 믿고 지나간다",
    async (_label, cookie) => {
      for (const path of ["/history", "/home", "/mypage"]) {
        const response = await proxy(guestWith(path, cookie));

        expect(response.status).toBe(200);
        expect(response.headers.get("location")).toBeNull();
      }
    },
  );

  // 다만 인증 쿠키가 **아예 없는** 체험 쿠키 단독은 예전 그대로 막힌다 — 게스트 차단 자체를 끄지 않았다는 못이다.
  test("체험 쿠키만 있으면 촬영 밖 보호 경로는 그대로 막는다", async () => {
    const response = await proxy(request("/history", `${GUEST_TRIAL_COOKIE}=1`));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(GUEST_RESTRICTED);
  });

  test.each(DEAD_SESSIONS)(
    "%s 가 있어도 촬영 흐름은 그대로 지나간다",
    async (_label, cookie) => {
      // 구멍을 닫으면서 "가입 없이 바로 촬영"까지 닫아 버리면 체험 흐름이 죽는다.
      for (const path of ["/create", "/create/capture", "/create/select", "/create/result"]) {
        const response = await proxy(guestWith(path, cookie));

        expect(response.status).toBe(200);
        expect(response.headers.get("location")).toBeNull();
      }
    },
  );

  /*
    반대쪽 못. **지금 로그인해 있는 것이 확인된 사람**(exp 가 남은 access)은 체험 쿠키가
    남아 있어도 회원 경로를 그대로 쓴다 — 그 사람은 실제로 회원이라 인증 API 가 답한다.
    이 못이 없으면 "게스트 쿠키가 있으면 무조건 게스트"로 고쳐도 위가 전부 통과한다.
  */
  test.each(["/home", "/mypage"])(
    "살아 있는 access 를 들었으면 %s 도 통과한다",
    async (path) => {
      const response = await proxy(
        request(path, `${accessToken(3600)}; ${GUEST_TRIAL_COOKIE}=1`),
      );

      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      // 통과시키되 체험 쿠키를 걷지는 않는다 — 걷는 자리는 소셜 콜백 하나뿐이다.
      expect(response.headers.get("set-cookie")).toBeNull();
    },
  );
});

// 공개 CTA에서 백엔드 조회를 하지 않고 새 문서가 정확한 체험 쿠키를 받는다.
describe("공개 촬영 진입", () => {
  test("새 방문자는 체험 쿠키를 받고 촬영으로 간다", async () => {
    const response = await proxy(request("/create/start"));
    expect(response.headers.get("location")).toBe(`${ORIGIN}/create`);
    expect(response.cookies.get(GUEST_TRIAL_COOKIE)?.value).toBe("1");
    expect(response.headers.get("Cache-Control")).toContain("no-store");
  });
  test("인증 쿠키가 있는 회원은 체험으로 덮지 않고 세션 확인 경로로 간다", async () => {
    const response = await proxy(request("/create/start", "refreshToken=existing-member"));
    expect(response.headers.get("location")).toBe(`${ORIGIN}/create?checkSession=1`);
    expect(response.cookies.get(GUEST_TRIAL_COOKIE)).toBeUndefined();
  });
  test("체험 쿠키가 있으면 남은 인증 쿠키와 무관하게 로컬 촬영을 유지한다", async () => {
    const response = await proxy(request("/create/start", `${GUEST_TRIAL_COOKIE}=1; ${accessToken(3600)}`));
    expect(response.headers.get("location")).toBe(`${ORIGIN}/create`);
    expect(response.cookies.get(GUEST_TRIAL_COOKIE)?.value).toBe("1");
  });
});

/*
  프록시는 matcher 에 든 경로에서만 돈다. 보호 경로가 목록(lib/protectedPaths.ts)에만 있고
  matcher 에 없으면 그 경로는 쿠키 없이도 열린다. 예전에는 proxy.ts 원문을 글자로 읽어 봤다 —
  `config` 를 직접 본다.
*/
describe("proxy matcher", () => {
  test("보호 경로는 하위 경로까지 전부 matcher 에 들어 있다", () => {
    // `:path*` 는 0개도 받아 /mypage 자체도, 하위 페이지(/mypage/policies)도 걸린다.
    expect(config.matcher).toEqual(
      expect.arrayContaining(PROTECTED_PATHS.map((path) => `${path}/:path*`)),
    );
  });

  // 사진 공유 링크(/s/<토큰>, 2026-11-16)는 받은 사람이 로그인 없이 연다 — 프록시가 돌 이유가 없다.
  test("사진 공유 링크는 matcher 에 없다", () => {
    expect(config.matcher.some((matcher) => matcher.startsWith("/s/"))).toBe(false);
  });
});

/*
  정지 계정은 마이페이지만 쓴다(lib/protectedPaths.ts 의 isBlockedAccountPath). 다른 보호 화면은
  API 가 전부 403 이라 빈 화면만 남으니 프록시가 미리 돌려보낸다.
*/
describe("proxy 정지 계정", () => {
  const blocked = `accessToken=${jwt(600, { status: "BLOCKED" })}`;

  test("마이페이지 밖의 보호 화면은 마이페이지로 돌려보낸다", async () => {
    for (const path of ["/home", "/history", "/studio/events/Ev1", "/admin"]) {
      const response = await proxy(request(path, blocked));

      expect(response.headers.get("location")).toBe(`${ORIGIN}/mypage?restricted=1`);
    }
  });

  test("마이페이지와 그 하위 화면은 그대로 연다", async () => {
    for (const path of ["/mypage", "/mypage/policies"]) {
      const response = await proxy(request(path, blocked));

      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
    }
  });

  test("만료된 토큰의 정지 표시는 믿지 않는다", async () => {
    const response = await proxy(request("/home", `accessToken=${jwt(-60, { status: "BLOCKED" })}`));

    expect(response.headers.get("location")).not.toBe(`${ORIGIN}/mypage?restricted=1`);
  });
});

describe("이미 로그인한 사람의 로그인·가입 화면", () => {
  function accessWith(claims: Record<string, unknown>) {
    return `accessToken=${jwt(600, claims)}`;
  }

  test("살아 있는 access 면 화면을 그리지 않고 홈으로 보낸다", async () => {
    for (const path of ["/login", "/signup"]) {
      const response = await proxy(request(path, accessToken(600)));

      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toBe(`${ORIGIN}/home`);
    }
  });

  test("돌아갈 곳이 있으면 그리로 보낸다 — 밖으로는 보내지 않는다", async () => {
    const inside = await proxy(request("/login?redirectTo=%2Fhistory", accessToken(600)));
    expect(inside.headers.get("location")).toBe(`${ORIGIN}/history`);

    const outside = await proxy(request("/login?redirectTo=%2F%2Fevil.test", accessToken(600)));
    expect(outside.headers.get("location")).toBe(`${ORIGIN}/home`);
  });

  test("만료된 access 만 있는 사람·처음 온 사람은 화면을 그대로 연다", async () => {
    for (const cookie of [accessToken(-60), STALE_AUTH, undefined]) {
      const response = await proxy(request("/login", cookie));

      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
    }
  });

  test("탈퇴 요청 계정은 보내지 않는다 — 로그인 화면이 탈퇴 취소를 묻는다", async () => {
    const response = await proxy(request("/login", accessWith({ status: "DELETED_REQUESTED" })));

    expect(response.status).toBe(200);
  });

  test("첫 화면도 살아 있는 access 면 홈으로 보낸다 — redirectTo 는 보지 않는다", async () => {
    const response = await proxy(request("/?redirectTo=%2Fhistory", accessToken(600)));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(`${ORIGIN}/home`);
  });

  test("서버가 거부해 다시 로그인하러 온 사람은 쿠키를 믿고 건너뛰지 않는다", async () => {
    for (const path of ["/login?reauth=1&redirectTo=%2Fhistory", "/login?socialError=1"]) {
      const response = await proxy(request(path, accessToken(600)));

      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
    }
  });

  test("첫 화면·로그인·가입 경로가 matcher 에 들어 있다", () => {
    expect(config.matcher).toEqual(expect.arrayContaining(["/", "/login", "/signup"]));
  });

  describe("refresh 만 남은 사람", () => {
    const originalFetch = global.fetch;
    const originalBase = process.env.NEXT_PUBLIC_BASE_URL;

    beforeEach(() => {
      process.env.NEXT_PUBLIC_BASE_URL = "https://api.harucut.test";
    });

    afterEach(() => {
      global.fetch = originalFetch;
      process.env.NEXT_PUBLIC_BASE_URL = originalBase;
    });

    function reissued(claims: Record<string, unknown> = {}) {
      const headers = new Headers();
      headers.append("set-cookie", `accessToken=${jwt(1800, claims)}; Path=/; HttpOnly; SameSite=Lax`);
      headers.append("set-cookie", "refreshToken=rotated; Path=/; HttpOnly; SameSite=Lax");
      return new Response("{}", { status: 200, headers });
    }

    test("서버에서 재발급하고, 새 쿠키를 실어 홈으로 보낸다", async () => {
      global.fetch = jest.fn().mockResolvedValue(reissued());

      for (const path of ["/", "/login"]) {
        const response = await proxy(request(path, "refreshToken=alive"));

        expect(response.status).toBe(307);
        expect(response.headers.get("location")).toBe(`${ORIGIN}/home`);
        const cookies = response.headers.getSetCookie().join("\n");
        expect(cookies).toContain("accessToken=header.");
        expect(cookies).toContain("refreshToken=rotated");
      }
      const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
      expect(String(url)).toBe("https://api.harucut.test/api/harucut/reissue");
      expect(init.headers.cookie).toBe("refreshToken=alive");
    });

    test("죽은 refresh 면 화면을 그대로 연다 — 홈과 로그인 사이를 돌지 않게", async () => {
      global.fetch = jest.fn().mockResolvedValue(new Response("{}", { status: 401 }));

      const response = await proxy(request("/login", "refreshToken=dead"));

      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
    });

    test("백엔드에 닿지 못해도 화면을 그대로 연다", async () => {
      global.fetch = jest.fn().mockRejectedValue(new Error("down"));

      const response = await proxy(request("/", "refreshToken=alive"));

      expect(response.status).toBe(200);
    });

    test("탈퇴 요청 계정은 보내지 않지만, 회전된 쿠키는 버리지 않는다", async () => {
      global.fetch = jest.fn().mockResolvedValue(reissued({ status: "DELETED_REQUESTED" }));

      const response = await proxy(request("/login", "refreshToken=alive"));

      expect(response.status).toBe(200);
      expect(response.headers.getSetCookie().join("\n")).toContain("refreshToken=rotated");
    });

    test("링크 미리 불러오기에서는 재발급하지 않는다 — refresh 회전이 겹치지 않게", async () => {
      global.fetch = jest.fn().mockResolvedValue(reissued());

      const prefetchHeaders: Record<string, string>[] = [
        { "next-router-prefetch": "1" },
        { "sec-purpose": "prefetch" },
        { purpose: "prefetch" },
      ];
      for (const headers of prefetchHeaders) {
        const response = await proxy(
          new NextRequest(new URL("/login", ORIGIN), { headers: { cookie: "refreshToken=alive", ...headers } }),
        );
        expect(response.status).toBe(200);
      }
      expect(global.fetch).not.toHaveBeenCalled();
    });

    test("살아 있는 access 가 있으면 재발급하지 않는다", async () => {
      global.fetch = jest.fn();

      await proxy(request("/login", `${accessToken(600)}; refreshToken=alive`));

      expect(global.fetch).not.toHaveBeenCalled();
    });
  });
});
