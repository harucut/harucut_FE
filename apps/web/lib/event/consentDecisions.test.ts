import { toConsentDecisions } from "@/lib/event/consentDecisions";

const ITEMS = [
  { code: "photo", version: 1, title: "사진 촬영", required: true },
  { code: "marketing", version: 3, title: "소식 받기", required: false },
];

describe("toConsentDecisions — 화면의 체크를 서버에 보내는 꼴로", () => {
  it("체크한 항목은 AGREED, 체크를 푼 항목은 DECLINED 다", () => {
    expect(toConsentDecisions(ITEMS, { photo: true, marketing: false })).toEqual([
      { code: "photo", version: 1, decision: "AGREED" },
      { code: "marketing", version: 3, decision: "DECLINED" },
    ]);
  });

  it("손대지 않은 항목(체크 기록 없음)도 빠뜨리지 않고 DECLINED 로 보낸다", () => {
    expect(toConsentDecisions(ITEMS, { photo: true })).toEqual([
      { code: "photo", version: 1, decision: "AGREED" },
      { code: "marketing", version: 3, decision: "DECLINED" },
    ]);
  });

  it("행사 항목에 없는 체크는 보내지 않는다", () => {
    expect(toConsentDecisions(ITEMS.slice(0, 1), { photo: true, gone: true })).toEqual([
      { code: "photo", version: 1, decision: "AGREED" },
    ]);
  });

  it("코드·판·결정만 싣는다 — 제목이나 필수 여부는 보내지 않는다", () => {
    expect(Object.keys(toConsentDecisions(ITEMS, {})[0])).toEqual(["code", "version", "decision"]);
  });

  it("항목이 없으면 빈 목록이다", () => {
    expect(toConsentDecisions([], { photo: true })).toEqual([]);
  });
});
