"use client";

import { BadgeCheck, Mail } from "lucide-react";
import { useEffect, useState } from "react";
import { validateEmail } from "@/lib/authValidation";
import { AuthField } from "@/components/auth/AuthField";
import { EMAIL_FIELD } from "@/components/auth/authFields";
import { EMAIL_CODE_EXPIRED_MESSAGE } from "@/components/auth/useEmailCodeChallenge";
import { Sentences } from "@/components/ui/Sentences";
import { Busy } from "@/components/ui/Busy";

type Props = {
  email: string;
  setEmail: (v: string) => void;
  onEmailChange?: (v: string) => void;
  emailLocked?: boolean;
  code: string;
  setCode: (v: string) => void;
  isSending: boolean;
  isVerifying: boolean;
  isVerified: boolean;
  codeExpiresAt?: number | null;
  emailError?: string | null;
  codeError?: string | null;
  onSend: (email: string) => Promise<boolean>;
  onVerify: (email: string, code: string) => Promise<boolean>;
};

function formatRemainingTime(remainingSeconds: number) {
  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = remainingSeconds % 60;

  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/**
 * 마감까지 남은 초. **렌더할 때마다 지금 시각으로 다시 잰다.**
 *
 * 예전에는 `now` 를 state 에 담아 두고 1초마다 갱신했는데, 그 값을 컴포넌트가 처음 그려질 때
 * 한 번 재고 인터벌은 코드를 보낸 뒤에야 시작했다. 그래서 페이지를 열어 두고 8초 뒤에
 * 코드를 보내면 타이머가 05:00 이 아니라 **05:08** 에서 시작했다가 1초 뒤 04:58 로 튀었다.
 * 늦게 누를수록 더 벌어졌다. 저장해 둔 시각은 낡는다 — 잴 때 재면 낡을 일이 없다.
 *
 * 올림으로 잰다. 5분 마감을 건 직후 남은 시간은 299.9초인데, 내림이면 04:59 부터 시작한다.
 */
function secondsUntil(deadline: number | null) {
  if (!deadline) return 0;
  return Math.max(Math.ceil((deadline - Date.now()) / 1000), 0);
}

export function EmailCodeSection({
  email,
  setEmail,
  onEmailChange,
  emailLocked = false,
  code,
  setCode,
  isSending,
  isVerifying,
  isVerified,
  codeExpiresAt = null,
  emailError,
  codeError,
  onSend,
  onVerify,
}: Props) {
  // 시계는 코드 입력(5분)에만 보인다. 인증 뒤 가입까지의 10분은 보이지 않게 두고, 지나면 훅이 인증을 풀며 알린다.
  const activeDeadline = isVerified ? null : codeExpiresAt;

  // 이 state 는 값을 쓰려고 두는 게 아니라 1초마다 다시 그리게 하려고 둔다.
  // 남은 시간은 아래에서 그릴 때마다 직접 잰다(secondsUntil 주석 참고).
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!activeDeadline) return;

    const intervalId = window.setInterval(() => {
      setTick((value) => value + 1);
    }, 1000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [activeDeadline]);

  const remainingSeconds = secondsUntil(codeExpiresAt);

  const hasSentCode = Boolean(codeExpiresAt);
  const isExpired = hasSentCode && remainingSeconds === 0;
  // 타이머가 도는 동안엔 '인증 확인'만, 전송 전·만료 후엔 '코드 보내기'만 (번갈아 노출).
  const showVerify = hasSentCode && !isExpired;
  const sendButtonLabel =
    isSending ? <Busy>전송 중</Busy> : hasSentCode ? "코드 다시 보내기" : "코드 보내기";

  return (
    <div className="flex flex-col gap-2.5">
      <AuthField
        {...EMAIL_FIELD}
        required
        value={email}
        onChange={(e) => {
          const nextValue = e.target.value;
          setEmail(nextValue);
          onEmailChange?.(nextValue);
        }}
        readOnly={emailLocked}
        error={emailError}
        check={(value) => validateEmail(value.trim())}
      />

      {/* 인증이 끝나면 한 줄이면 된다.
          예전에는 같은 말을 세 번 했다 — 방패 아이콘 배지, "이메일 인증이 완료되었어요",
          그리고 "인증 완료" 칩. 거기에 "이메일을 수정하면 인증 코드 입력 영역이 다시
          나타납니다"까지 붙었는데, 그건 사용자가 알아야 할 사실이 아니라 화면이 스스로를
          설명하는 말이었다. 이메일을 고치면 실제로 그렇게 되므로 미리 알려 줄 필요가 없다. */}
      {isVerified ? (
        <div className="rounded-2xl border border-(--hc-accent-soft-border) bg-(--hc-accent-soft-bg) px-3 py-2">
          <p className="text-[11px] font-medium text-(--hc-text)">
            이메일 인증이 완료되었어요.
          </p>
        </div>
      ) : (
        <>
          {hasSentCode ? (
            <div
              className={`rounded-2xl border px-3 py-2 ${
                isExpired
                  ? "border-(--hc-danger-border) bg-(--hc-danger-soft-bg)"
                  : "border-(--hc-accent-soft-border) bg-(--hc-accent-soft-bg)"
              }`}
            >
              <div className="flex items-center justify-between gap-3">
                {/* 문장 앞 시계 아이콘은 뺐다(2026-11-14) — 남은 시간은 오른쪽 숫자가 말한다. */}
                <p
                  className={`text-[11px] ${
                    isExpired ? "text-(--hc-danger)" : "text-(--hc-text)"
                  }`}
                >
                  <Sentences text={isExpired
                    ? EMAIL_CODE_EXPIRED_MESSAGE
                    : "인증 코드가 전송되었어요. 5분 안에 입력해 주세요."} />
                </p>
                {!isExpired ? (
                  <span className="hc-button-secondary rounded-full border px-2 py-0.5 text-[11px] font-medium">
                    {formatRemainingTime(remainingSeconds)}
                  </span>
                ) : null}
              </div>
            </div>
          ) : null}

          {/* 인증 코드 입력 + 단일 토글 버튼을 한 줄로. 전송 전·만료 후엔 '코드 보내기',
             타이머가 도는 동안엔 '인증 확인'만 노출(번갈아). radius·높이는 다른 입력칸과 동일. */}
          <div className="flex items-stretch gap-2">
            {/* 서버가 보내는 코드는 숫자가 아니라 영숫자 6자리다(예: VJG4K4).
                inputMode="numeric" 이었을 때는 휴대폰에서 숫자 키패드가 떠서 글자를 칠 수 없었다. */}
            <input
              id="email-code"
              name="code"
              aria-label="인증 코드"
              aria-invalid={Boolean(codeError)}
              aria-describedby={codeError ? "email-code-error" : undefined}
              value={code}
              // 대문자로 바꿔 담는 것은 보이기용이 아니라 보내는 값 자체다. CSS 로만 대문자로
              // 보이게 하면 소문자로 친 사람은 화면엔 맞게 보이는데 서버엔 다른 값이 간다.
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="인증 코드 입력"
              inputMode="text"
              autoCapitalize="characters"
              autoComplete="one-time-code"
              autoCorrect="off"
              spellCheck={false}
              maxLength={6}
              className="hc-input h-11 min-w-0 flex-1 rounded-xl border px-3.5 font-mono text-[14px] tracking-[0.12em] placeholder:font-sans placeholder:tracking-normal disabled:opacity-50"
            />

            {showVerify ? (
              <button
                type="button"
                disabled={isVerifying || !code.trim()}
                onClick={async () => {
                  await onVerify(email.trim(), code.trim());
                }}
                className="hc-accent-chip inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border px-4 text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-40"
              >
                {isVerifying ? null : <BadgeCheck size={14} />}
                <span>{isVerifying ? <Busy>확인 중</Busy> : "인증 확인"}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={isSending}
                onClick={async () => {
                  await onSend(email.trim());
                }}
                className="hc-button-secondary inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border px-4 text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-40"
              >
                {isSending ? null : <Mail size={14} />}
                <span>{sendButtonLabel}</span>
              </button>
            )}
          </div>

          {codeError ? (
            <p id="email-code-error" role="alert" className="text-[12px] text-(--hc-danger)">
              <Sentences text={codeError} />
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
