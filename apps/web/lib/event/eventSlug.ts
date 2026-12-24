/**
 * 행사 주소(slug) 문법 — 영문 소문자·숫자·하이픈 3~40자(ADR-0007). 서버 규칙과 같다(lib/studio/studioApi.ts 의 slug 주석).
 * 주소를 만드는 칸(Studio), 참가 화면(/e/<slug>), 서버 조회, BFF 프록시가 같은 식으로 본다.
 */
export const EVENT_SLUG_PATTERN = /^[a-z0-9-]{3,40}$/;
