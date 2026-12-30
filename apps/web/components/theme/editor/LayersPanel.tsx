"use client";

import { memo, type ReactNode } from "react";
import { useShallow } from "zustand/react/shallow";

import { useThemeEditorStore } from "@/lib/themeEditorStore";
import type { EditorComponent } from "@/lib/types/themeEditor";
import { componentImageSrc } from "@/lib/canvas/componentSource";
import {
  Lock,
  LockOpen,
  Eye,
  EyeOff,
  ChevronUp,
  ChevronDown,
  Copy,
  Trash2,
  Undo2,
  Redo2,
  Type,
} from "lucide-react";

/** 요소 종류를 부르는 말. 화면에 코드값(TEXT·STICKER)을 그대로 보이지 않는다. */
export const COMPONENT_TYPE_LABEL: Record<EditorComponent["type"], string> = {
  TEXT: "글자",
  STICKER: "스티커",
  PHOTO: "사진",
};

export const LayersPanel = memo(function LayersPanel() {
  const {
    components,
    activeId,
    setActive,
    remove,
    duplicate,
    moveLayerUp,
    moveLayerDown,
    toggleHidden,
    toggleLocked,
    undo,
    redo,
    canUndo,
    canRedo,
  } = useThemeEditorStore(
    useShallow((s) => ({
      components: s.components,
      activeId: s.activeId,
      setActive: s.setActive,
      remove: s.remove,
      duplicate: s.duplicate,
      moveLayerUp: s.moveLayerUp,
      moveLayerDown: s.moveLayerDown,
      toggleHidden: s.toggleHidden,
      toggleLocked: s.toggleLocked,
      undo: s.undo,
      redo: s.redo,
      canUndo: s.past.length > 0,
      canRedo: s.future.length > 0,
    })),
  );

  const list = [...components].reverse();

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold">레이어</p>
        {/* 지운 걸 되돌릴 길이 없으면 편집을 조심스러워한다. 이동·크기·삭제·추가 모두 여러 단계로 오간다. */}
        {/* size-9 가 아니라 h-9 w-9 로 적는다 — 터치 화면에서 44px 로 넓히는 전역 규칙(globals.css)이 그 두 클래스를 본다. */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={undo}
            disabled={!canUndo}
            aria-label="되돌리기"
            title="되돌리기 (Ctrl/⌘+Z)"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-(--hc-border-strong) text-(--hc-text) disabled:opacity-35"
          >
            <Undo2 className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={!canRedo}
            aria-label="다시 하기"
            title="다시 하기 (Ctrl/⌘+Shift+Z)"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-(--hc-border-strong) text-(--hc-text) disabled:opacity-35"
          >
            <Redo2 className="size-4" aria-hidden />
          </button>
        </div>
      </div>

      {list.length === 0 ? (
        <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-[12px] text-zinc-400">
          아직 추가한 요소가 없어요.
        </div>
      ) : (
        <div className="flex flex-col gap-2 custom-scroll lg:max-h-50 lg:overflow-y-auto">
          {list.map((c, idx) => (
            <LayerRow
              key={c.id}
              c={c}
              active={c.id === activeId}
              isFirst={idx === 0}
              isLast={idx === list.length - 1}
              onSelect={() => setActive(c.id)}
              onDelete={() => remove(c.id)}
              onDup={() => duplicate(c.id)}
              onUp={() => moveLayerUp(c.id)}
              onDown={() => moveLayerDown(c.id)}
              onToggleHidden={() => toggleHidden(c.id)}
              onToggleLocked={() => toggleLocked(c.id)}
            />
          ))}
        </div>
      )}
    </section>
  );
});

function LayerRow({
  c,
  active,
  isFirst,
  isLast,
  onSelect,
  onDelete,
  onDup,
  onUp,
  onDown,
  onToggleHidden,
  onToggleLocked,
}: {
  c: EditorComponent;
  active: boolean;
  isFirst: boolean;
  isLast: boolean;
  onSelect: () => void;
  onDelete: () => void;
  onDup: () => void;
  onUp: () => void;
  onDown: () => void;
  onToggleHidden: () => void;
  onToggleLocked: () => void;
}) {
  const label = COMPONENT_TYPE_LABEL[c.type];
  // 글자는 내용으로 알아본다. 스티커·사진은 옆의 그림으로 알아본다.
  const title = c.type === "TEXT" ? `${c.source.slice(0, 14)}${c.source.length > 14 ? "…" : ""}` : label;

  // 레이어 제어 액션 목록
  const actions: {
    key: string;
    title: string;
    icon: ReactNode;
    onClick: () => void;
    active?: boolean;
    danger?: boolean;
    disabled?: boolean;
  }[] = [
    {
      key: "lock",
      title: c.locked ? "잠금 해제" : "잠금",
      icon: c.locked ? <Lock size={14} /> : <LockOpen size={14} />,
      onClick: onToggleLocked,
      active: c.locked,
    },
    {
      key: "hide",
      title: c.hidden ? "숨김 해제" : "숨김",
      icon: c.hidden ? <EyeOff size={14} /> : <Eye size={14} />,
      onClick: onToggleHidden,
      active: c.hidden,
    },
    {
      key: "up",
      title: "위로",
      icon: <ChevronUp size={14} />,
      onClick: onUp,
      disabled: isFirst,
    },
    {
      key: "down",
      title: "아래로",
      icon: <ChevronDown size={14} />,
      onClick: onDown,
      disabled: isLast,
    },
    {
      key: "dup",
      title: "복제",
      icon: <Copy size={14} />,
      onClick: onDup,
    },
    {
      key: "delete",
      title: "삭제",
      icon: <Trash2 size={14} />,
      onClick: onDelete,
      danger: true,
    },
  ];

  // 터치 화면은 단추 여섯이 44px 씩이라 이름과 한 줄에 들어가지 않는다. 이름 아래 줄로 내린다.
  return (
    <div
      className={[
        "rounded-xl border p-2 flex flex-wrap items-center gap-2",
        active
          ? "border-(--hc-primary-line) bg-(--hc-accent-soft-bg) shadow-[0_14px_32px_var(--hc-shadow)]"
          : "border-(--hc-border) bg-(--hc-surface-strong)",
        c.hidden ? "opacity-60" : "",
      ].join(" ")}
    >
      <button
        type="button"
        onClick={onSelect}
        className="flex min-w-0 flex-1 items-center gap-2 pointer-coarse:basis-full"
      >
        {c.type !== "TEXT" ? (
          <div className="h-8 w-8 overflow-hidden rounded-lg border border-zinc-800 bg-(--hc-surface-muted)">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={componentImageSrc(c)}
              crossOrigin="anonymous"
              alt=""
              className="h-full w-full object-contain"
              draggable={false}
            />
          </div>
        ) : (
          <div className="h-8 w-8 rounded-lg border border-zinc-800 bg-(--hc-surface-muted) flex items-center justify-center text-zinc-300">
            <Type aria-hidden size={14} />
          </div>
        )}

        <div className="min-w-0 text-left">
          <p className="text-xs text-zinc-200 truncate">{title}</p>
          {c.type === "TEXT" ? <p className="text-[11px] text-(--hc-muted)">{label}</p> : null}
        </div>
      </button>

      <div className="flex items-center gap-1 pointer-coarse:w-full pointer-coarse:flex-wrap pointer-coarse:justify-between pointer-coarse:gap-0">
        {actions.map(({ key, ...action }) => (
          <MiniIconBtn key={key} {...action} />
        ))}
      </div>
    </div>
  );
}

function MiniIconBtn({
  onClick,
  icon,
  title,
  active,
  danger,
  disabled,
}: {
  onClick: () => void;
  icon: ReactNode;
  title: string;
  active?: boolean;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={title}
      disabled={disabled}
      className={[
        "h-8 w-8 rounded-lg border inline-flex items-center justify-center",
        danger
          ? "border-(--hc-danger-border) bg-(--hc-danger-soft-bg) text-(--hc-danger) hover:brightness-110"
          : active
          ? "border-(--hc-accent-soft-border) bg-(--hc-accent-soft-bg) text-(--hc-primary-strong) hover:bg-(--hc-accent-soft-bg)"
          : "border-(--hc-border) bg-(--hc-surface) text-(--hc-muted) hover:bg-(--hc-background-tint)",
        disabled ? "opacity-50 cursor-not-allowed" : "",
      ].join(" ")}
    >
      {icon}
    </button>
  );
}
