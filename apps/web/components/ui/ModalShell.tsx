import type { ReactNode, Ref } from "react";

/** 가운데 카드형 창의 배경. 좁은 화면에서는 아래에, `sm` 부터 가운데에 놓인다. */
const DIALOG_OVERLAY_CLASS =
  "fixed inset-0 z-120 flex items-end justify-center hc-modal px-4 py-6 sm:items-center";
/** 아래에서 올라오는 시트의 배경. 좁은 화면에서는 여백 없이 바닥에 붙는다. */
const SHEET_OVERLAY_CLASS =
  "fixed inset-0 z-120 flex items-end justify-center hc-modal sm:items-center sm:px-4 sm:py-6";
const CARD_CLASS =
  "hc-surface-card relative w-full max-w-sm rounded-3xl border p-5 shadow-(--hc-card-shadow)";

type Props = {
  /**
   * `useModalDialog` 가 돌려준 ref. **훅은 여는 쪽이 부른다** — 초기 포커스·Tab 트랩·Escape 의
   * 소유자는 그 훅이고(AGENTS.md 「규칙의 소유자」), 여기는 마크업만 맡는다. 창마다 닫기 가드
   * (`requestClose`)와 열림 조건이 달라 훅 호출을 이 안으로 옮기지 않았다.
   */
  dialogRef: Ref<HTMLDivElement>;
  labelledBy: string;
  describedBy?: string;
  variant?: "dialog" | "sheet";
  /** 배경 클래스를 통째로 바꾼다. 약관 재동의 창만 쓴다(z-130, `hc-modal` 없이 직접 색). */
  overlayClassName?: string;
  /** 배경을 누르면 할 일. 없으면 배경 버튼을 그리지 않는다(닫을 수 없는 창). */
  onBackdropClick?: () => void;
  /** 배경 버튼을 `disabled` 로 잠근다. 비밀번호 창만 쓴다 — 나머지는 눌림을 `requestClose` 가 막는다. */
  backdropDisabled?: boolean;
  /** 배경 버튼을 보조기술과 Tab 순서에서 뺀다. 창 안에 닫기 버튼이 따로 있을 때(공유 창). */
  backdropHidden?: boolean;
  cardClassName?: string;
  /** 카드에 붙일 `data-*` 속성. */
  cardData?: Record<`data-${string}`, string | boolean>;
  /** 카드 **밖**, 배경 안에 함께 그릴 것(공유 창의 안내 띠). */
  outside?: ReactNode;
  children: ReactNode;
};

/**
 * 모달 창의 껍데기 — 배경, 배경을 눌러 닫는 버튼, `role="dialog"` 카드.
 *
 * 같은 세 겹이 창마다 복사돼 있던 것을 모았다. 창마다 달랐던 것(배경 버튼의 잠금 방식,
 * 카드 클래스, 약관 창의 배경색)은 맞추지 않고 prop 으로 그대로 남겼다.
 */
export function ModalShell({
  dialogRef,
  labelledBy,
  describedBy,
  variant = "dialog",
  overlayClassName,
  onBackdropClick,
  backdropDisabled,
  backdropHidden = false,
  cardClassName = CARD_CLASS,
  cardData,
  outside,
  children,
}: Props) {
  return (
    <div className={overlayClassName ?? (variant === "sheet" ? SHEET_OVERLAY_CLASS : DIALOG_OVERLAY_CLASS)}>
      {onBackdropClick ? (
        backdropHidden ? (
          <button type="button" aria-hidden="true" tabIndex={-1} onClick={onBackdropClick} className="absolute inset-0" />
        ) : (
          <button
            type="button"
            aria-label="닫기"
            onClick={onBackdropClick}
            disabled={backdropDisabled}
            className="absolute inset-0"
          />
        )
      ) : null}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        className={cardClassName}
        {...cardData}
      >
        {children}
      </div>
      {outside}
    </div>
  );
}
