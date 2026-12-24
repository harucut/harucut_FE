import type { ConsentDecision, ConsentItem } from "@/lib/event/types";

/**
 * 화면에서 받은 체크(코드 → 동의 여부)를 `submitConsents` 가 보내는 꼴로 바꾼다.
 * 행사의 안내 항목 전부를 보낸다 — 체크하지 않은 항목은 DECLINED 다. 판(version)은 화면이 받은 그대로 싣는다.
 */
export function toConsentDecisions(
  items: Pick<ConsentItem, "code" | "version">[],
  decisions: Record<string, boolean>,
): { code: string; version: number; decision: ConsentDecision }[] {
  return items.map((item) => ({
    code: item.code,
    version: item.version,
    decision: decisions[item.code] ? "AGREED" : "DECLINED",
  }));
}
