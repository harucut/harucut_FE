import { PAYMENTS_ENABLED, PRICING_VISIBLE } from "@/constants/company";
import { GUEST_MEMBER_ONLY_ITEMS, withJosa } from "@harucut/shared";

// FAQ 단일 소스 — 랜딩·요금제·/faq가 모두 여기서 가져온다(중복 제거, 한 곳만 고치면 전부 반영).
// surfaces: 어느 화면에 노출할지 태깅. /faq 페이지는 항상 FAQ_ITEMS 전체를 보여준다.
export type FaqItem = {
  q: string;
  a: string;
  surfaces?: ("landing" | "pricing")[];
  // 비회원에게만 의미 있는 항목. 로그인 상태의 /pricing에서는 감춘다(/faq에는 항상 나온다).
  guestOnly?: boolean;
  // 앱에서 스토어 구독을 파는 동안 보일 답(/pricing 은 storeSelling, /faq 는 FaqAnswer). 「준비 중」 답과 구독 버튼이 함께 보이면 안 된다.
  storeA?: string;
  // 요금제에 관한 질문. 요금제를 숨긴 동안(PRICING_VISIBLE)에는 /faq 에서도 뺀다.
  aboutPlans?: boolean;
};

const ALL_FAQ_ITEMS: FaqItem[] = [
  {
    q: "비회원도 사용할 수 있나요?",
    // 실제로 비회원이 할 수 있는 범위 — 찍고 그 이미지를 받는 데까지다.
    // 권한의 출처는 lib/protectedPaths.ts 의 GUEST_ALLOWED_PREFIXES 이고, 이미지는
    // app/create/result/page.tsx 의 guestMode 분기가 blob 으로 바로 내려받는다.
    // 다운로드가 열려 있어야 행사 참가자의 "가입 없이 그 자리에서 가져간다"가 성립한다.
    // 목록은 @harucut/shared 한 벌에서 읽는다. 문장째 적어 두면 모달·안내와 갈라진다 —
    // 실제로 갤러리 불러오기가 목록에 붙는 동안 이 문장만 옛 세 항목으로 남아 있었다.
    a: `네, 가입 없이도 촬영하고 결과 이미지를 바로 내려받을 수 있어요. ${withJosa(GUEST_MEMBER_ONLY_ITEMS, "은/는")} 무료 가입 후 이용할 수 있어요.`,
    surfaces: ["landing", "pricing"],
    guestOnly: true,
  },
  {
    q: "촬영은 어떻게 하나요? 꼭 카메라가 있어야 하나요?",
    a: "브라우저나 앱 카메라로 8장을 찍고 마음에 드는 4장을 고르면 돼요. 찍기 전에 프레임을 직접 만들어 두면 촬영할 때 골라 쓸 수 있어요.",
  },
  {
    q: "프레임을 직접 꾸밀 수 있나요?",
    a: "네. 프레임 색과 배경 이미지를 고르고 텍스트·스티커를 올려 위치·회전까지 직접 편집할 수 있어요. 직접 만든 프레임은 저장해두고 다음 촬영에 다시 쓸 수 있어요.",
  },
  {
    q: "내 사진은 안전하게 보관되나요? 다른 사람에게 공개되나요?",
    a: "내 기록은 기본적으로 비공개예요. 모두에게 노출되는 공개 피드는 없고, 공유는 내가 직접 링크를 보낼 때만 이뤄져요.",
    surfaces: ["landing"],
  },
  {
    q: "무료 플랜과 유료 플랜은 뭐가 다른가요?",
    aboutPlans: true,
    // 서버가 요금제로 가르는 것은 커스텀 프레임 개수와 보관 기간 둘뿐이다.
    // 보정은 등급과 무관하게 모두 되고 광고는 아직 없다 — 적으면 사실이 아니다.
    a: PAYMENTS_ENABLED
      ? "커스텀 프레임 개수와 사진 보관 기간이 달라요. 무료는 사진을 3일간 보관하고 커스텀 프레임은 저장할 수 없어요. 베이직은 커스텀 프레임 3개와 3개월 보관을 제공해요. 보정 필터는 두 플랜 모두 쓸 수 있어요."
      : "개인 유료 요금제는 준비 중이에요. 요금제 표의 개수와 보관 기간은 도입 예정 기준이며, 현재 계정의 프레임 보관 한도는 로그인 후 마이페이지에서 확인할 수 있어요. 촬영·다운로드·보정 필터는 가입 없이도 이용할 수 있어요.",
    surfaces: ["landing", "pricing"],
    storeA: "앱에서는 로그인한 뒤 요금제 화면에서 베이직을 구독할 수 있어요. 요금제 표의 개수와 보관 기간은 도입 예정 기준이고, 지금 내 계정에 적용되는 한도는 마이페이지에서 확인할 수 있어요. 촬영·다운로드·보정 필터는 가입 없이도 이용할 수 있어요.",
  },
  {
    q: "플랜은 언제든 바꿀 수 있나요?",
    aboutPlans: true,
    a: "결제 기능은 아직 준비 중이라 지금은 플랜을 바꿀 수 없어요. 결제가 열리면 마이페이지에서 올리거나 내릴 수 있고, 요금제를 내리면 하위 플랜의 보관 기간·개수까지만 유지되고 초과분은 삭제되지 않고 비활성화돼요.",
    storeA: "앱에서는 로그인한 뒤 요금제 화면의 구독 버튼으로 베이직을 시작할 수 있어요. 해지는 App Store·Google Play 의 구독 관리에서 해요.",
    surfaces: ["pricing"],
  },
  {
    q: "로그인은 어떻게 하나요?",
    a: "이메일로 가입하거나 카카오·네이버 같은 소셜 계정으로 간편하게 시작할 수 있어요.",
  },
  {
    q: "계정은 어떻게 삭제하나요?",
    // Play Console 의 「계정 삭제 URL」로 /faq 를 건다 — 앱을 지운 사람도 여기서 방법을
    // 찾아야 한다. 처리방침 본문에 넣으면 그 자체가 개정이라(처리방침 14. 시행 7일 전 공지) 여기 둔다.
    // 7일 유예 문장은 마이페이지 탈퇴 확인창(app/mypage/page.tsx handleExit)과 같아야 한다.
    a: "하루컷 웹(www.harucut.com) 또는 앱에서 로그인한 뒤 마이페이지 → 회원 탈퇴를 누르면 돼요. 탈퇴 신청일부터 7일 안에 다시 로그인하면 계정을 복구할 수 있고, 7일이 지나면 사진과 프레임이 모두 삭제돼요. 로그인할 수 없으면 고객센터 이메일로 요청해 주세요.",
  },
  {
    q: "휴대폰에서도 쓸 수 있나요? 앱이 따로 있나요?",
    // 안드로이드 앱은 아직 공개 스토어에 없다(com.harucut.android, 2026-11-24 내부 테스트만). 사이트 어디에도
    // 받을 경로가 없는데 "제공해요"라고 하면 받으러 갔다가 못 받는다. 등재되면 이 답에
    // 스토어 링크를 함께 넣는다 — 링크 없는 "제공해요"가 다시 생기지 않게.
    a: "웹은 휴대폰·태블릿에서 앱처럼 보이도록 반응형으로 동작해요. 안드로이드 앱은 준비 중이에요.",
    surfaces: ["landing"],
  },
];

export const FAQ_ITEMS: FaqItem[] = PRICING_VISIBLE ? ALL_FAQ_ITEMS : ALL_FAQ_ITEMS.filter((item) => !item.aboutPlans);

// 요금제 페이지는 결제 관련 항목만 노출한다.
// ("landing" 태그는 랜딩이 FAQ 섹션을 되살릴 때를 위해 데이터에만 남겨둔다.)
export const PRICING_FAQ = ALL_FAQ_ITEMS.filter((item) =>
  item.surfaces?.includes("pricing"),
);
