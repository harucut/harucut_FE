"use client";

import { useCallback, useState } from "react";
import { useEmailCodeChallenge } from "@/components/auth/useEmailCodeChallenge";
import {
  getApiErrorDetails,
  getUserFacingApiErrorMessage,
} from "@/lib/apiError";
import { validateEmail, validatePassword } from "@/lib/authValidation";
import {
  requestPasswordResetCode,
  resetPassword,
  verifyPasswordResetCode,
} from "@/lib/auth/passwordResetApi";

export type Step = "VERIFY_CODE" | "RESET_PASSWORD";

export type Errors = {
  email?: string | null;
  code?: string | null;
  newPassword?: string | null;
  confirmPassword?: string | null;
  common?: string | null;
};

export function useForgotPasswordFlow() {
  const [step, setStep] = useState<Step>("VERIFY_CODE");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errors, setErrors] = useState<Errors>({});

  const [email, setEmail] = useState("");
  // 코드 칸·5분 시계와 확인 전 검사는 가입 화면과 같이 쓴다.
  const { code, setCode, codeExpiresAt, markSent, stopClock, clear: clearChallenge, check } =
    useEmailCodeChallenge({ notSentMessage: "먼저 인증 코드를 받아 주세요." });
  const [resetToken, setResetToken] = useState<string | null>(null);

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [emailLocked, setEmailLocked] = useState(false);

  const description =
    step === "VERIFY_CODE"
      ? "가입한 이메일로 받은 인증 코드를 입력해 주세요."
      : "새 비밀번호를 설정해 주세요.";

  const sendCode = useCallback(async () => {
    setErrors({});
    setIsSubmitting(true);

    const normalizedEmail = email.trim();
    const emailError = validateEmail(normalizedEmail);

    if (emailError) {
      setErrors({ email: emailError });
      setIsSubmitting(false);
      return false;
    }

    try {
      await requestPasswordResetCode(normalizedEmail);
      setEmailLocked(true);
      markSent(normalizedEmail);
      return true;
    } catch (error) {
      console.error(error);
      // 가입되지 않은 계정(AUTH-020), 소셜 전용 계정, 재요청 쿨다운(AUTH-040, 429)이
      // 전부 이 한 문장으로 뭉개지고 있었다. 서버 코드에 맞는 문구를 우선한다.
      setErrors({
        common: getUserFacingApiErrorMessage(
          error,
          "인증 코드를 보내지 못했어요. 잠시 후 다시 시도해 주세요.",
        ),
      });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }, [email, markSent]);

  const verifyCode = useCallback(async () => {
    setErrors({});
    setIsSubmitting(true);

    const normalizedEmail = email.trim();
    const normalizedCode = code.trim();
    const rejection = check(normalizedEmail, normalizedCode);

    if (rejection) {
      setErrors({ [rejection.field]: rejection.message });
      setIsSubmitting(false);
      return false;
    }

    try {
      const token = await verifyPasswordResetCode(normalizedEmail, normalizedCode);
      setResetToken(token);
      stopClock();
      setStep("RESET_PASSWORD");
      return true;
    } catch (error) {
      console.error(error);
      setErrors({
        common: getUserFacingApiErrorMessage(
          error,
          "인증에 실패했어요. 이메일과 코드를 다시 확인해 주세요.",
        ),
      });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }, [check, code, email, stopClock]);

  const submitNewPassword = useCallback(async () => {
    setErrors({});
    setIsSubmitting(true);

    if (!resetToken) {
      setErrors({
        common: "인증 정보가 없어요. 처음부터 다시 진행해 주세요.",
      });
      setIsSubmitting(false);
      return false;
    }

    const passwordError = validatePassword(newPassword);
    if (passwordError) {
      setErrors({ newPassword: passwordError });
      setIsSubmitting(false);
      return false;
    }

    if (!confirmPassword) {
      setErrors({ confirmPassword: "새 비밀번호 확인을 입력해 주세요." });
      setIsSubmitting(false);
      return false;
    }

    if (newPassword !== confirmPassword) {
      setErrors({ confirmPassword: "비밀번호가 서로 일치하지 않아요." });
      setIsSubmitting(false);
      return false;
    }

    try {
      await resetPassword(resetToken, newPassword);
      return true;
    } catch (error) {
      console.error(error);
      // 재설정 토큰이 만료됐거나 이미 쓰였다(AUTH-011). 공통 문구는 「다시 로그인」이라 이 화면에선
      // 틀린 안내다 — 코드 단계로 되돌려 새 코드를 받게 한다. 이메일은 그대로 둔다.
      if (getApiErrorDetails(error).code === "AUTH-011") {
        setResetToken(null);
        clearChallenge();
        setStep("VERIFY_CODE");
        setErrors({ code: "인증 시간이 지났어요. 인증 코드를 다시 받아 주세요." });
        return false;
      }
      setErrors({
        common: getUserFacingApiErrorMessage(
          error,
          "비밀번호 변경에 실패했어요. 잠시 후 다시 시도해 주세요.",
        ),
      });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }, [clearChallenge, confirmPassword, newPassword, resetToken]);

  const restart = useCallback(() => {
    setStep("VERIFY_CODE");
    setErrors({});
    setIsSubmitting(false);
    setEmail("");
    clearChallenge();
    setResetToken(null);
    setNewPassword("");
    setConfirmPassword("");
    setEmailLocked(false);
  }, [clearChallenge]);

  return {
    step,
    description,
    isSubmitting,
    errors,

    email,
    setEmail,
    code,
    setCode,
    emailLocked,
    codeExpiresAt,

    sendCode,
    verifyCode,

    newPassword,
    setNewPassword,
    confirmPassword,
    setConfirmPassword,
    submitNewPassword,

    restart,
  };
}
