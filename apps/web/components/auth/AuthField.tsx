"use client";

import { Eye, EyeOff } from "lucide-react";
import { useEffect, useId, useRef, useState, type InputHTMLAttributes } from "react";
import { Sentences } from "@/components/ui/Sentences";

type AuthFieldProps = {
  label: string;
  error?: string | null;
  /** 문장 없이 칸만 빨갛게 표시한다(문장은 다른 칸이 말할 때). */
  invalid?: boolean;
  /**
   * 다음 칸으로 넘어갈 때 하는 검사. 치는 동안에는 하지 않는다. 비워 둔 칸은 보지 않는다 — 비었다는 말은 보낼 때 한다.
   * 다른 칸과 견주면 `input.form` 에서 찾는다.
   */
  check?: (value: string, input: HTMLInputElement) => string | null;
} & InputHTMLAttributes<HTMLInputElement>;

export function AuthField({
  label,
  error: submitError,
  invalid = false,
  check,
  id,
  type,
  onChange,
  onBlur,
  ...inputProps
}: AuthFieldProps) {
  const isPassword = type === "password";
  const errorId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [show, setShow] = useState(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);
  // 보낸 뒤 이 칸을 고쳤는가. 고친 값에 지난 오류를 계속 붙여 두지 않는다. 새 오류가 오거나 다시 보내면 푼다.
  const [edited, setEdited] = useState(false);
  const [seenError, setSeenError] = useState(submitError);
  if (seenError !== submitError) {
    setSeenError(submitError);
    setEdited(false);
    if (submitError) setLeaveError(null);
  }

  useEffect(() => {
    const form = inputRef.current?.form;
    const onSubmit = () => {
      setLeaveError(null);
      setEdited(false);
    };
    form?.addEventListener("submit", onSubmit);
    return () => form?.removeEventListener("submit", onSubmit);
  }, []);

  const error = leaveError ?? (edited ? null : submitError);
  const red = Boolean(error) || (invalid && !edited);
  const inputType = !isPassword ? type : show ? "text" : "password";

  return (
    <div className="flex flex-col gap-1.5 text-[13px]">
      <label htmlFor={id} className="font-medium text-(--hc-text)">
        {label}
      </label>

      <div className="relative">
        {/*
          44px 입력·13px 라벨. 예전에는 36px 에 11px 라벨이라, 모바일에서 입력 글자만 16px 로
          강제되는 순간(globals.css pointer:coarse) 라벨이 각주처럼 보이고 위계가 뒤집혔다.
          이메일은 자동 대문자·맞춤법 교정이 값을 망치므로 끈다.
        */}
        <input
          ref={inputRef}
          id={id}
          type={inputType}
          className={[
            "hc-input h-11 w-full rounded-xl border px-3.5 pr-12 text-[14px]",
            red ? "border-(--hc-danger)" : "",
          ].join(" ")}
          {...(type === "email"
            ? { spellCheck: false, autoCapitalize: "none", inputMode: "email" as const }
            : {})}
          {...inputProps}
          onChange={(event) => {
            setLeaveError(null);
            setEdited(true);
            onChange?.(event);
          }}
          onBlur={(event) => {
            const value = event.target.value;
            if (edited && value) setLeaveError(check?.(value, event.target) ?? null);
            onBlur?.(event);
          }}
          aria-invalid={red ? true : inputProps["aria-invalid"]}
          aria-describedby={[inputProps["aria-describedby"], error ? errorId : null].filter(Boolean).join(" ") || undefined}
        />

        {isPassword ? (
          <button
            type="button"
            onClick={() => setShow((prev) => !prev)}
            className="absolute right-0 top-0 grid size-11 place-items-center rounded-full text-(--hc-muted) transition hover:text-(--hc-text)"
            aria-label={show ? "비밀번호 숨기기" : "비밀번호 보기"}
            title={show ? "비밀번호 숨기기" : "비밀번호 보기"}
          >
            {show ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        ) : null}
      </div>

      {error ? (
        <p id={errorId} role="alert" className="text-[12px] leading-relaxed text-(--hc-danger)"><Sentences text={error} /></p>
      ) : null}
    </div>
  );
}
