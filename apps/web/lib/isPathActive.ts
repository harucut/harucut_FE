/** 지금 주소가 그 메뉴의 화면이거나 그 아래 화면인가. `/home` 은 `/homework` 를 켜지 않는다. */
export function isPathActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}
