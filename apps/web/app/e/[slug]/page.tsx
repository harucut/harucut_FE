import { notFound } from "next/navigation";
import { EventParticipation } from "@/components/participation/EventParticipation";
import { EVENT_SLUG_PATTERN } from "@/lib/event/eventSlug";
import { loadPublicEventOnServer } from "@/lib/event/publicEventServer";

/** 개인 휴대폰 참가 — 주최자가 배포한 행사 링크·QR 로 들어온다(기획 R5 4절). */
export default async function EventPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  // ADR-0007 slug 문법(소문자·숫자·하이픈 3~40자). 다른 모양은 행사 주소가 아니다.
  if (!EVENT_SLUG_PATTERN.test(slug)) notFound();
  return <EventParticipation slug={slug} initialEvent={await loadPublicEventOnServer(slug)} />;
}
