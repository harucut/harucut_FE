/**
 * 카카오톡으로 바로 보내기(카카오 JavaScript SDK 의 스크랩 공유).
 *
 * 2026-12-01 「카톡이랑 인스타는 안넘어가고 ios 공유하기가 다시 뜬데」: 웹은 사진 파일을 카카오톡에 바로 넣을 길이 없어
 * 기기 공유 창을 거쳤다. 카카오 SDK 는 받는 사람 페이지(/s/<토큰>) 링크를 카카오톡 친구 고르기로 바로 보낸다 —
 * 말풍선에 그 페이지의 og:image(사진)가 뜨고, 누르면 사진을 보고 저장한다.
 *
 * - 키: `NEXT_PUBLIC_KAKAO_JS_KEY`(카카오 앱 1660793 의 JavaScript 키 — 웹에 그대로 실리는 공개 키). 없으면 이 길은 꺼지고
 *   예전처럼 공유 창으로 간다.
 * - 도메인: 카카오 앱의 플랫폼 > Web 사이트 도메인에 www.harucut.com·harucut.com 이 있어야 한다(등록됨, 2026-11-22).
 * - 스크립트는 공유 창을 열 때 미리 받는다. 누른 뒤에 받으면 제스처가 풀려 카카오톡을 여는 이동이 막힌다.
 */
const SDK_URL = "https://t1.kakaocdn.net/kakao_js_sdk/2.8.2/kakao.min.js";
const SDK_INTEGRITY = "sha384-zt/G7/KfaRQ9dT/QIkS0ujMtzouJqzuSJcXVQu50x0rl/+mD1dc70AeOejVbMD9E";

type KakaoSdk = {
  init: (key: string) => void;
  isInitialized: () => boolean;
  Share: { sendScrap: (options: { requestUrl: string }) => void };
};

declare global {
  interface Window {
    Kakao?: KakaoSdk;
  }
}

function kakaoJsKey(): string | null {
  return process.env.NEXT_PUBLIC_KAKAO_JS_KEY?.trim() || null;
}

let loading: Promise<KakaoSdk | null> | null = null;

/** SDK 를 받아 초기화한다. 키가 없거나 받지 못하면 null — 부르는 쪽은 예전 길로 간다. */
export function loadKakaoSdk(): Promise<KakaoSdk | null> {
  const key = kakaoJsKey();
  if (!key || typeof document === "undefined") return Promise.resolve(null);
  if (loading) return loading;
  const attempt = new Promise<KakaoSdk | null>((resolve) => {
    const fail = () => resolve(null);
    const ready = () => {
      const sdk = window.Kakao;
      if (!sdk) return fail();
      try {
        if (!sdk.isInitialized()) sdk.init(key);
        resolve(sdk);
      } catch {
        fail();
      }
    };
    if (window.Kakao) return ready();
    const script = document.createElement("script");
    script.src = SDK_URL;
    script.integrity = SDK_INTEGRITY;
    script.crossOrigin = "anonymous";
    script.async = true;
    script.onload = ready;
    script.onerror = fail;
    document.head.appendChild(script);
  });
  loading = attempt;
  // 못 쓰게 끝난 결과는 붙잡아 두지 않는다 — 다음에 공유 창을 열 때 다시 시도한다.
  // (SDK 가 이미 있으면 위 약속이 만들어지는 도중에 끝나므로, 비우는 일은 대입 뒤에 한다.)
  void attempt.then((sdk) => {
    if (!sdk && loading === attempt) loading = null;
  });
  return attempt;
}

/** 이미 받아 둔 SDK 로 링크를 카카오톡에 보낸다. 누름 안에서 동기로 불러야 한다. 못 보냈으면 false. */
export function sendLinkToKakao(url: string): boolean {
  const sdk = typeof window === "undefined" ? undefined : window.Kakao;
  if (!sdk?.isInitialized?.()) return false;
  try {
    sdk.Share.sendScrap({ requestUrl: url });
    return true;
  } catch {
    return false;
  }
}
