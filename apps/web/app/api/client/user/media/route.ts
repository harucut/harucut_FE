import { buildResponse, forward } from "@/app/api/client/_proxy";

const BASE_URL = process.env.NEXT_PUBLIC_BASE_URL;

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const page = searchParams.get("page")?.trim();
  const size = searchParams.get("size")?.trim();

  // forward()는 options.url만 사용하고 들어온 쿼리스트링을 전달하지 않으므로,
  // 페이지네이션 파라미터(page/size)도 여기서 명시적으로 백엔드 URL에 붙여야 한다.
  // 스웨거상 이 엔드포인트가 받는 쿼리는 page/size뿐이다(미디어는 사진 전용이라 type 필터 없음).
  const url = new URL(`${BASE_URL}/api/auth/user/media`);
  if (page) url.searchParams.set("page", page);
  if (size) url.searchParams.set("size", size);
  // 기록 달력의 한 달 필터(YYYY-MM). 형식이 틀리면 백엔드가 GEN-002 로 막으니 맞는 것만 넘긴다.
  const month = searchParams.get("month")?.trim();
  if (month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month)) url.searchParams.set("month", month);
  // 기록 검색(BE #91). 이름은 앞뒤 공백을 떼고 넘긴다. 날짜는 YYYY-MM-DD 만 — 형식이 틀리면 백엔드가 GEN-005 로 막는다.
  const title = searchParams.get("title")?.trim().slice(0, 100);
  if (title) url.searchParams.set("title", title);
  for (const key of ["startDate", "endDate"]) {
    const value = searchParams.get(key)?.trim();
    if (value && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(value)) url.searchParams.set(key, value);
  }

  const upstream = await forward(req, {
    method: "GET",
    url: url.toString(),
    forwardBody: false,
  });

  return buildResponse(upstream, req);
}
