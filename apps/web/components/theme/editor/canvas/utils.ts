import type Konva from "konva";
import type { GroupConfig } from "konva/lib/Group";

/** EditableNode 가 만들어 글자·이미지 노드의 Konva Group 에 그대로 펼치는 공통 설정. */
export type NodeGroupConfig = Partial<GroupConfig> & {
  onClick: () => void;
  onTap: () => void;
  onMouseDown: () => void;
  onTouchStart: () => void;
  onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) => void;
};

/** 숫자 범위를 [min, max]로 제한 */
function clamp(v: number, min: number, max: number) {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

/** styleJson에서 opacity를 안전하게 추출 */
export function getOpacity(styleJson: unknown): number {
  const o =
    typeof styleJson === "object" &&
    styleJson !== null &&
    "opacity" in styleJson
      ? (styleJson as { opacity?: unknown }).opacity
      : undefined;

  const n = typeof o === "number" ? o : 1;
  return clamp(n, 0, 1);
}
