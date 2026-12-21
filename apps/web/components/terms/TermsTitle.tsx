type Props = {
  title: string;
  required: boolean;
  /** 빠뜨린 필수 약관. 가입 화면만 쓴다 — [필수] 표시를 빨갛게 한다. */
  missing?: boolean;
};

/** 약관 한 줄의 글자 — `[필수]`/`[선택]` 표시와 약관 이름. 가입·재동의 화면이 같이 쓴다. */
export function TermsTitle({ title, required, missing = false }: Props) {
  return (
    <span>
      <span
        className={
          missing
            ? "text-(--hc-danger)"
            : required
              ? "text-(--hc-primary-strong)"
              : "text-(--hc-muted)"
        }
      >
        {required ? "[필수]" : "[선택]"}
      </span>{" "}
      {title}
    </span>
  );
}
