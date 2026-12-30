"use client";

import { memo, useMemo } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from "lucide-react";
import { COMPONENT_TYPE_LABEL } from "@/components/theme/editor/LayersPanel";
import { NUDGE_STEP } from "@/constants/editorNudge";
import { isBlankSourceComponent } from "@/lib/frameApi";
import { useThemeEditorStore } from "@/lib/themeEditorStore";
import type { EditorComponent, TextStyleJson } from "@/lib/types/themeEditor";
import { Sentences } from "@/components/ui/Sentences";
import { useCheckOnLeave } from "@/hooks/useCheckOnLeave";

type OpacityStyle = { opacity?: number };

// styleJson에서 opacity를 안전하게 읽기
function getOpacity(styleJson: EditorComponent["styleJson"]): number {
  const opacity = (styleJson as OpacityStyle | undefined)?.opacity;
  return Number.isFinite(opacity as number) ? (opacity as number) : 1;
}

// styleJson의 나머지 속성은 두고 opacity 만 갱신
function setOpacity(
  c: EditorComponent,
  opacity: number,
): EditorComponent["styleJson"] {
  const base = (c.styleJson ?? {}) as OpacityStyle;
  return { ...base, opacity };
}

export const InspectorPanel = memo(function InspectorPanel() {
  const components = useThemeEditorStore((s) => s.components);
  const activeId = useThemeEditorStore((s) => s.activeId);
  const update = useThemeEditorStore((s) => s.updateComponent);
  const nudge = useThemeEditorStore((s) => s.nudge);

  // 현재 선택된 컴포넌트
  const active = useMemo(
    () => components.find((c) => c.id === activeId) ?? null,
    [components, activeId],
  );

  if (!active) {
    return (
      <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
        <p className="text-sm font-semibold">속성</p>
        <p className="mt-2 text-[12px] text-zinc-400">
          캔버스에서 요소를 선택하세요.
        </p>
      </section>
    );
  }

  const opacity = getOpacity(active.styleJson);

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold">속성</p>
        <span className="text-[11px] text-(--hc-muted)">{COMPONENT_TYPE_LABEL[active.type]}</span>
      </div>

      {/* 공통 */}
      <Row label="불투명도">
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={opacity}
          onChange={(e) => {
            const next = Number(e.target.value);
            update(active.id, { styleJson: setOpacity(active, next) });
          }}
          className="w-full"
        />
        <span className="w-10 text-right text-[11px] text-zinc-300">
          {Math.round(opacity * 100)}%
        </span>
      </Row>

      <Row label="회전">
        <input
          type="range"
          min={-180}
          max={180}
          step={1}
          value={active.rotation ?? 0}
          onChange={(e) =>
            update(active.id, { rotation: Number(e.target.value) })
          }
          className="w-full"
        />
        <span className="w-10 text-right text-[11px] text-zinc-300">
          {Math.round(active.rotation ?? 0)}°
        </span>
      </Row>

      {active.type === "TEXT" && (
        <TextInspector
          c={active}
          onChange={(patch) => update(active.id, patch)}
        />
      )}

      <div className="grid grid-cols-2 gap-2">
        {([ ["x", "가로 위치"], ["y", "세로 위치"], ["width", "너비"], ["height", "높이"] ] as const).map(([field, label]) => (
          <label key={field} className="flex flex-col gap-1 text-xs text-(--hc-muted)">
            {label}
            <input type="number" step={10} disabled={active.locked}
              // 위치는 음수도 된다. 아이폰 숫자 키패드에는 빼기가 없어 너비·높이에만 띄운다.
              inputMode={field === "width" || field === "height" ? "numeric" : undefined}
              min={field === "width" || field === "height" ? 1 : undefined}
              value={Math.round(active[field])}
              onChange={(e) => {
                const value = e.currentTarget.valueAsNumber;
                if (!Number.isFinite(value)) return;
                update(active.id, { [field]: field === "width" || field === "height" ? Math.max(1, value) : value });
              }} className="hc-input h-11 rounded-lg px-3 text-sm tabular-nums" />
          </label>
        ))}
      </div>

      {/*
        손잡이를 끌지 않는 대체 조작. 작은 손잡이는 손가락으로 정확히 잡기 어렵고, 키보드만 쓰는
        사람은 끌 수가 없다(기획 R5 5절). 캔버스에서 레이어를 고른 뒤 방향키로도 움직인다.
      */}
      <div className="flex items-center gap-3">
        <span className="w-14 text-[12px] text-zinc-400">이동</span>
        <div className="flex gap-1">
          {([
            ["왼쪽으로 이동", -NUDGE_STEP, 0, ArrowLeft],
            ["위로 이동", 0, -NUDGE_STEP, ArrowUp],
            ["아래로 이동", 0, NUDGE_STEP, ArrowDown],
            ["오른쪽으로 이동", NUDGE_STEP, 0, ArrowRight],
          ] as const).map(([label, dx, dy, Icon]) => (
            <button
              key={label}
              type="button"
              aria-label={label}
              title={`${label} (방향키)`}
              disabled={active.locked}
              onClick={() => nudge(active.id, dx, dy)}
              className="flex size-11 items-center justify-center rounded-lg border border-(--hc-border-strong) text-(--hc-text) disabled:opacity-35"
            >
              <Icon className="size-4" aria-hidden />
            </button>
          ))}
        </div>
      </div>
    </section>
  );
});

function TextInspector({
  c,
  onChange,
}: {
  c: EditorComponent;
  onChange: (patch: Partial<EditorComponent>) => void;
}) {
  const style = (c.styleJson ?? {}) as TextStyleJson;

  // 서버는 컴포넌트 source 를 빈 값으로 받지 않는다(minLength 1). 그래서 글자를 지운
  // 레이어는 저장 요청에서 빠진다(판정은 lib/frameApi.ts 의 isBlankSourceComponent — 안내와 필터가 같은 함수를 본다). 지우는 것 자체를 막으면 고쳐 쓰지도
  // 못하므로, 막는 대신 사라질 것을 미리 알린다.
  const { typing, watch } = useCheckOnLeave();
  const isBlank = isBlankSourceComponent(c) && typing === null;
  const blankHintId = `text-source-hint-${c.id}`;

  return (
    <div className="flex flex-col gap-3">
      {/*
        경고는 Row(=<label>) **밖**에 둔다. 안에 넣으면 라벨 텍스트로 딸려 들어가
        입력칸 이름이 "텍스트 글자가 비어 있어요…" 가 되고, aria-describedby 로 한 번 더
        읽혀 같은 문장을 두 번 듣는다. 이름은 "텍스트", 설명은 경고 하나로 나눈다.
        들여쓰기(4.25rem)는 Row 의 라벨 칸(w-14) + gap-3 만큼이라 입력칸에 줄이 맞는다.
      */}
      <div className="flex flex-col gap-1" {...watch}>
        <Row label="텍스트">
          <input
            value={c.source}
            onChange={(e) => onChange({ source: e.target.value })}
            aria-describedby={isBlank ? blankHintId : undefined}
            className="w-full rounded-lg border border-(--hc-border) bg-(--hc-surface-strong) px-3 py-2 text-xs text-(--hc-text)"
          />
        </Row>
        {isBlank ? (
          <p id={blankHintId} className="pl-[4.25rem] text-[11px] text-amber-300">
            <Sentences text="글자가 비어 있어요. 이 레이어는 저장되지 않아요." />
          </p>
        ) : null}
      </div>

      <Row label="폰트">
        <input
          value={style.fontFamily ?? "Pretendard"}
          onChange={(e) =>
            onChange({
              styleJson: { ...style, fontFamily: e.target.value },
            })
          }
          className="w-full rounded-lg border border-(--hc-border) bg-(--hc-surface-strong) px-3 py-2 text-xs text-(--hc-text)"
        />
      </Row>

      <Row label="크기">
        <input
          type="range"
          min={12}
          max={420}
          step={1}
          value={style.fontSize ?? 48}
          onChange={(e) =>
            onChange({
              styleJson: { ...style, fontSize: Number(e.target.value) },
            })
          }
          className="w-full"
        />
        <span className="w-10 text-right text-[11px] text-zinc-300">
          {style.fontSize ?? 48}
        </span>
      </Row>

      <Row label="색">
        <input
          type="color"
          value={style.color ?? "#ffffff"}
          onChange={(e) =>
            onChange({
              styleJson: { ...style, color: e.target.value },
            })
          }
          className="h-9 w-12 rounded-lg border border-(--hc-border) bg-(--hc-surface-strong)"
        />
        <select
          value={style.textAlign ?? "center"}
          onChange={(e) => {
            const v = e.target.value;
            const align: TextStyleJson["textAlign"] =
              v === "left" || v === "center" || v === "right" ? v : "center";
            onChange({ styleJson: { ...style, textAlign: align } });
          }}
          className="flex-1 rounded-lg border border-(--hc-border) bg-(--hc-surface-strong) px-3 py-2 text-xs text-(--hc-text)"
        >
          <option value="left">왼쪽</option>
          <option value="center">가운데</option>
          <option value="right">오른쪽</option>
        </select>
      </Row>
    </div>
  );
}

// 라벨을 <label> 로 감싸 컨트롤과 연결한다. span 으로 두면 스크린리더가 슬라이더를
// 이름 없이 "슬라이더"로만 읽는다 — 이 패널의 컨트롤 전부가 그랬다.
// 각 Row 에는 폼 컨트롤이 하나씩만 들어간다(옆의 값 표시는 컨트롤이 아니다).
function Row({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="flex items-center gap-3">
      <span className="w-14 text-[12px] text-zinc-400">{label}</span>
      <div className="flex flex-1 items-center gap-2">{children}</div>
    </label>
  );
}
