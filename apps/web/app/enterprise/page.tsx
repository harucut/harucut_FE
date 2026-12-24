import type { Metadata } from "next";
import { EnterpriseView } from "@/components/enterprise/EnterpriseView";

export const metadata: Metadata = {
  title: "행사 포토부스 · QR·태블릿 네컷사진 | 하루컷",
  description:
    "팬미팅·축제·사내 행사·결혼식에 쓰는 네컷사진 포토부스입니다. 참가자는 앱 설치나 가입 없이 QR을 찍어 휴대폰으로 찍거나 현장 태블릿에서 찍고, 결과 링크로 사진을 받습니다. 비용은 행사 규모와 기간에 맞춰 견적으로 안내합니다.",
  alternates: { canonical: "/enterprise" },
};

export default function EnterprisePage() {
  return <EnterpriseView />;
}
