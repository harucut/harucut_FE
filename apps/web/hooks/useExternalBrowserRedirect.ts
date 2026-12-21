import { useEffect } from "react";

import { leaveInAppBrowser, type InAppKind } from "@/lib/externalBrowser";
// `window.__HARUCUT_NATIVE__` 의 전역 타입 선언을 위해 불러온다.
import "@/lib/nativeBridge";
import { copyText } from "@/lib/share";

/**
 * 인앱 브라우저(카카오/라인/인스타 등)에서 열렸을 때
 * 외부 브라우저로 유도하는 훅
 *
 * 나가는 주소는 lib/externalBrowser.ts 가 만든다. **누구를 내보낼지는 여기서 정한다** — 그 파일의
 * `detectInAppBrowser` 와 범위가 다르다(아래 `detectForAutoRedirect`).
 */
export function useExternalBrowserRedirect() {
  useEffect(() => {
    const userAgent = navigator.userAgent.toLowerCase();
    const href = window.location.href;
    const url = new URL(href);

    if (url.searchParams.get("openExternalBrowser") === "1") {
      return;
    }

    /*
      결과 수령(/r#<token>)은 자동으로 내보내지 않는다.
      - 토큰이 fragment 에 있다. 안드로이드 intent:// 주소는 `#Intent;` 앞의 `#토큰` 을 보존한다는
        보장이 없어, 외부 브라우저가 토큰 없이 열릴 수 있다.
      - 카카오톡 탈출은 링크 전체를 `?url=` 에 실어 앱에 넘긴다 — 결과 링크를 중계 주소에 옮기지
        않는다는 규칙(기획 R5 16절)과 부딪힌다.
      결과 화면은 카메라가 필요 없어 인앱 브라우저 안에서도 받을 수 있다.
    */
    if (url.pathname === "/r") {
      return;
    }

    // 우리 앱 셸은 인앱 브라우저가 아니다. 이 검사가 없으면 앱이 켜지자마자 자기 화면을
    // 밖의 크롬으로 내보내고 빈 껍데기만 남는다. UA 토큰은 apps/mobile 셸이 붙인다.
    if (userAgent.includes("harucutapp") || window.__HARUCUT_NATIVE__) {
      return;
    }

    const kind = detectForAutoRedirect(userAgent);

    // iOS 의 일반 인앱 브라우저는 밖으로 나가는 주소가 없다. 주소를 복사해 두고 Safari 를 띄운다.
    if (kind === "other" && /iphone|ipad|ipod/.test(userAgent)) {
      void (async () => {
        // 복사에 실패해도 안내와 Safari 열기는 그대로 한다.
        await copyText(href).catch(() => undefined);
        alert(
          'URL이 클립보드에 복사되었어요.\n\n아래에서 Safari가 열리면 주소창을 길게 눌러 "붙여넣기 및 이동"을 선택해 주세요.',
        );
        window.location.replace("x-web-search://?");
      })();
      return;
    }

    leaveInAppBrowser(href, kind, /android/.test(userAgent));
  }, []);

  return null;
}

/**
 * 자동으로 내보낼 인앱 브라우저인가(소문자 UA).
 *
 * `detectInAppBrowser`(lib/externalBrowser.ts)보다 **넓고, 한 군데는 좁다.**
 *  - 라인·밴드는 `line`·`band` 가 들어 있기만 하면 참이다(그쪽은 `line/`·` line `·`band/`).
 *  - 그 밖의 앱은 일반 브라우저 UA 면 뺀다 — 네이버 웨일처럼 앱 이름이 든 일반 브라우저를 내보내지 않는다.
 */
function detectForAutoRedirect(userAgent: string): InAppKind {
  if (userAgent.includes("kakaotalk")) return "kakao";
  if (userAgent.includes("line")) return "line";

  const isInAppName =
    userAgent.includes("instagram") ||
    userAgent.includes("fb_iab") ||
    userAgent.includes("fban") ||
    userAgent.includes("fbios") ||
    userAgent.includes("fbss") ||
    userAgent.includes("fb4a") ||
    userAgent.includes("twitter") ||
    userAgent.includes("kakaostory") ||
    userAgent.includes("band") ||
    userAgent.includes("everytimeapp") ||
    userAgent.includes("snapchat") ||
    userAgent.includes("naver");

  // 일반 브라우저 UA 판별
  const isRegularBrowser =
    userAgent.includes("samsungbrowser") ||
    (userAgent.includes("wv") === false &&
      (userAgent.includes("chrome") ||
        userAgent.includes("firefox") ||
        userAgent.includes("fxios") ||
        userAgent.includes("safari") ||
        userAgent.includes("crios") ||
        userAgent.includes("edgios") ||
        userAgent.includes("edga") ||
        userAgent.includes("whale")));

  return isInAppName && !isRegularBrowser ? "other" : null;
}
