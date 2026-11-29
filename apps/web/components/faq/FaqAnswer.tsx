"use client";

import type { FaqItem } from "@/constants/faq";
import { useStorePlusPrice } from "@/components/subscription/StoreSubscriptionActions";

/** 앱이 스토어 구독을 파는 동안(상품 가격을 받았을 때)에는 판매 기준 답(storeA)을 보인다. 그 밖엔 기본 답. */
export function FaqAnswer({ item }: { item: FaqItem }) {
  const price = useStorePlusPrice();
  return <>{price && item.storeA ? item.storeA : item.a}</>;
}
